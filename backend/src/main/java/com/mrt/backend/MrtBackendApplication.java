package com.mrt.backend;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.sql.Statement;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

@SpringBootApplication
@Import(in.mrt.DataSeeder.class)
public class MrtBackendApplication {
    public static void main(String[] args) {
        SpringApplication.run(MrtBackendApplication.class, args);
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    SecurityFilterChain security(HttpSecurity h) throws Exception {
        return h.csrf(c -> c.disable())
                .cors(c -> {})
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        .anyRequest().permitAll())
                .build();
    }

    @Bean
    CorsConfigurationSource cors(@Value("${mrt.cors-origins}") String origins) {
        CorsConfiguration c = new CorsConfiguration();
        c.setAllowedOrigins(Arrays.stream(origins.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList());
        c.setAllowedMethods(List.of("*"));
        c.setAllowedHeaders(List.of("*"));
        c.setAllowCredentials(true);
        UrlBasedCorsConfigurationSource s = new UrlBasedCorsConfigurationSource();
        s.registerCorsConfiguration("/**", c);
        return s;
    }
}

@RestController
@CrossOrigin(origins = {"http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173", "http://localhost:8443"})
@RequestMapping("/api")
class MrtController {
    static final Map<String, Long> tokens = new ConcurrentHashMap<>();

    private static final String USER_SELECT =
            "SELECT id, first_name, last_name, " +
            "TRIM(CONCAT(first_name, CASE WHEN last_name IS NOT NULL AND last_name <> '' THEN CONCAT(' ', last_name) ELSE '' END)) AS name, " +
            "email, phone, role, CASE WHEN account_locked THEN 'SUSPENDED' ELSE 'ACTIVE' END AS status, created_at " +
            "FROM users";

    private final JdbcTemplate db;
    private final PasswordEncoder enc;
    private final String adminEmail;
    private final String adminPassword;
    private final RestClient mlClient;

    MrtController(
            JdbcTemplate db,
            PasswordEncoder enc,
            @Value("${mrt.admin-email}") String adminEmail,
            @Value("${mrt.admin-password}") String adminPassword,
            @Value("${mrt.ml.base-url:http://localhost:8000}") String mlBaseUrl
    ) {
        this.db = db;
        this.enc = enc;
        this.adminEmail = adminEmail;
        this.adminPassword = adminPassword;
        this.mlClient = RestClient.builder()
                .requestFactory(new SimpleClientHttpRequestFactory())
                .baseUrl(mlBaseUrl.replaceAll("/+$", ""))
                .build();
    }

    private Object normalizeValue(Object v) {
        if (v instanceof Map<?, ?> m) {
            Map<String, Object> out = new LinkedHashMap<>();
            m.forEach((k, val) -> out.put(k == null ? null : String.valueOf(k).toLowerCase(Locale.ROOT), normalizeValue(val)));
            return out;
        }
        if (v instanceof List<?> list) {
            return list.stream().map(this::normalizeValue).toList();
        }
        return v;
    }

    Map<String, Object> normRow(Map<String, Object> row) {
        if (row == null) return null;
        Map<String, Object> out = new LinkedHashMap<>();
        row.forEach((k, v) -> out.put(k == null ? null : k.toLowerCase(Locale.ROOT), normalizeValue(v)));
        return out;
    }

    List<Map<String, Object>> normList(List<Map<String, Object>> rows) {
        return rows.stream().map(this::normRow).toList();
    }

    Map<String, Object> ok(Object d) {
        return Map.of("success", true, "data", normalizeValue(d));
    }

    Map<String, Object> fail(String m) {
        return Map.of("success", false, "message", m);
    }

    long insertId(String sql, Object... args) {
        KeyHolder kh = new GeneratedKeyHolder();
        db.update(conn -> {
            var ps = conn.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS);
            for (int i = 0; i < args.length; i++) {
                ps.setObject(i + 1, args[i]);
            }
            return ps;
        }, kh);
        Map<String, Object> keys = kh.getKeys();
        Object key = keys == null ? null : (keys.get("ID") != null ? keys.get("ID") : keys.get("id"));
        return key == null ? 0 : ((Number) key).longValue();
    }

    long id(Map<String, Object> b, String k) {
        return Long.parseLong(String.valueOf(b.get(k)));
    }

    private String[] splitName(Object rawName, String fallbackEmail) {
        String full = rawName == null ? "" : String.valueOf(rawName).trim();
        if (full.isEmpty()) {
            String prefix = fallbackEmail != null && fallbackEmail.contains("@")
                    ? fallbackEmail.substring(0, fallbackEmail.indexOf('@'))
                    : "Customer";
            return new String[]{prefix, null};
        }
        int idx = full.indexOf(' ');
        if (idx < 0) return new String[]{full, null};
        String last = full.substring(idx + 1).trim();
        return new String[]{full.substring(0, idx), last.isEmpty() ? null : last};
    }

    private Long auth(String h) {
        if (h == null || !h.startsWith("Bearer ")) return null;
        return tokens.get(h.substring(7).trim());
    }

    int adminAuthorizationStatus(String header) {
        Long userId = auth(header);
        if (userId == null) return 401;
        List<Map<String, Object>> rows = db.queryForList("SELECT role, account_locked FROM users WHERE id=?", userId);
        if (rows.isEmpty()) return 401;
        Object locked = rows.get(0).get("account_locked");
        if (Boolean.TRUE.equals(locked) || "true".equalsIgnoreCase(String.valueOf(locked))) return 401;
        String role = String.valueOf(rows.get(0).getOrDefault("role", "CUSTOMER")).trim().toUpperCase(Locale.ROOT);
        return ("ADMIN".equals(role) || "SUPER_ADMIN".equals(role)) ? 200 : 403;
    }

    // ─── Auth ─────────────────────────────────────────────────────────────────

    @PostMapping("/auth/register")
    Map<String, Object> register(@RequestBody Map<String, Object> b) {
        String e = String.valueOf(b.get("email")).trim().toLowerCase(Locale.ROOT);
        if (!db.queryForList("SELECT id FROM users WHERE email=?", e).isEmpty()) {
            return fail("Email already registered");
        }
        String[] parts = splitName(b.get("name"), e);
        long id = insertId(
                "INSERT INTO users(first_name, last_name, email, password_hash, phone, role, email_verified, account_locked) VALUES(?,?,?,?,?,'CUSTOMER',false,false)",
                parts[0], parts[1], e, enc.encode(String.valueOf(b.get("password"))), b.get("phone")
        );
        String t = UUID.randomUUID().toString();
        tokens.put(t, id);
        return ok(Map.of("token", t, "user", normRow(db.queryForMap(USER_SELECT + " WHERE id=?", id))));
    }

    @PostMapping("/auth/login")
    Map<String, Object> login(@RequestBody Map<String, Object> b) {
        String e = String.valueOf(b.get("email")).trim().toLowerCase(Locale.ROOT);
        String p = String.valueOf(b.get("password"));
        if (e.equals(adminEmail.toLowerCase(Locale.ROOT)) && p.equals(adminPassword)) {
            List<Map<String, Object>> x = db.queryForList("SELECT id FROM users WHERE email=?", e);
            long id = x.isEmpty()
                    ? insertId("INSERT INTO users(first_name, last_name, email, password_hash, role, email_verified, account_locked) VALUES('MRT','Admin',?,?,'SUPER_ADMIN',true,false)", e, enc.encode(p))
                    : ((Number) x.get(0).get("id")).longValue();
            String t = UUID.randomUUID().toString();
            tokens.put(t, id);
            return ok(Map.of("token", t, "user", normRow(db.queryForMap(USER_SELECT + " WHERE id=?", id))));
        }
        List<Map<String, Object>> x = normList(db.queryForList("SELECT * FROM users WHERE email=? AND account_locked=false", e));
        if (x.isEmpty() || !enc.matches(p, String.valueOf(x.get(0).get("password_hash")))) {
            return fail("Invalid email or password");
        }
        long id = ((Number) x.get(0).get("id")).longValue();
        db.update("UPDATE users SET last_login_at=CURRENT_TIMESTAMP WHERE id=?", id);
        String t = UUID.randomUUID().toString();
        tokens.put(t, id);
        return ok(Map.of("token", t, "user", normRow(db.queryForMap(USER_SELECT + " WHERE id=?", id))));
    }

    @PostMapping("/auth/logout")
    Map<String, Object> logout(@RequestHeader(value = "Authorization", required = false) String h) {
        if (h != null && h.startsWith("Bearer ")) {
            tokens.remove(h.substring(7).trim());
        }
        return ok("Logged out");
    }

    @GetMapping("/auth/me")
    Map<String, Object> me(@RequestHeader(value = "Authorization", required = false) String h) {
        Long id = auth(h);
        if (id == null) return fail("Not authenticated");
        List<Map<String, Object>> rows = normList(db.queryForList(USER_SELECT + " WHERE id=?", id));
        return rows.isEmpty() ? fail("Not authenticated") : ok(rows.get(0));
    }

    // ─── Storefront ───────────────────────────────────────────────────────────

    @GetMapping("/products")
    Map<String, Object> products(@RequestParam(required = false) String search) {
        String q = "SELECT p.*, c.name AS category FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.status='ACTIVE'";
        if (search != null && !search.isBlank()) {
            String s = "%" + search.toLowerCase(Locale.ROOT) + "%";
            return ok(normList(db.queryForList(q + " AND LOWER(p.name) LIKE ? ORDER BY p.featured DESC, p.id DESC", s)));
        }
        return ok(normList(db.queryForList(q + " ORDER BY p.featured DESC, p.id DESC")));
    }

    @GetMapping("/products/{id}")
    Map<String, Object> product(@PathVariable long id) {
        return ok(normRow(db.queryForMap("SELECT p.*, c.name AS category FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.id=?", id)));
    }

    @GetMapping("/products/{id}/images")
    Map<String, Object> images(@PathVariable long id) {
        return ok(normList(db.queryForList("SELECT * FROM product_images WHERE product_id=? ORDER BY sort_order, id", id)));
    }

    @GetMapping("/products/featured")
    Map<String, Object> featured() {
        return ok(normList(db.queryForList("SELECT p.*, c.name AS category FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.status='ACTIVE' AND p.featured=true ORDER BY p.id DESC")));
    }

    @GetMapping("/products/offers")
    Map<String, Object> productOffers() {
        return ok(normList(db.queryForList("SELECT p.*, c.name AS category FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.status='ACTIVE' AND p.original_price IS NOT NULL AND p.original_price>p.price ORDER BY p.id DESC")));
    }

    @GetMapping("/categories")
    Map<String, Object> cats() {
        return ok(normList(db.queryForList("SELECT * FROM categories WHERE active=true ORDER BY name")));
    }

    @GetMapping("/categories/{id}")
    Map<String, Object> cat(@PathVariable long id) {
        return ok(db.queryForMap("SELECT * FROM categories WHERE id=?", id));
    }

    @GetMapping("/categories/{id}/image")
    Map<String, Object> categoryImage(@PathVariable long id) {
        return ok(db.queryForMap("SELECT id, image_url FROM categories WHERE id=?", id));
    }

    // ─── Cart & Wishlist ──────────────────────────────────────────────────────

    @GetMapping("/cart")
    Map<String, Object> cart(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        return ok(db.queryForList("SELECT ci.*, p.name, p.price, p.image_url, p.stock FROM cart_items ci JOIN carts c ON c.id=ci.cart_id JOIN products p ON p.id=ci.product_id WHERE c.user_id=?", u));
    }

    @PostMapping("/cart/items")
    Map<String, Object> addCart(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        long p = id(b, "productId");
        int q = Integer.parseInt(String.valueOf(b.getOrDefault("quantity", 1)));
        List<Map<String, Object>> c = db.queryForList("SELECT id FROM carts WHERE user_id=?", u);
        long cid = c.isEmpty() ? insertId("INSERT INTO carts(user_id) VALUES(?)", u) : ((Number) c.get(0).get("id")).longValue();
        List<Map<String, Object>> i = db.queryForList("SELECT id, quantity FROM cart_items WHERE cart_id=? AND product_id=?", cid, p);
        if (i.isEmpty()) db.update("INSERT INTO cart_items(cart_id, product_id, quantity) VALUES(?,?,?)", cid, p, q);
        else db.update("UPDATE cart_items SET quantity=quantity+? WHERE id=?", q, i.get(0).get("id"));
        return cart(h);
    }

    @PutMapping("/cart/items/{id}")
    Map<String, Object> updateCart(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        db.update("UPDATE cart_items SET quantity=? WHERE id=? AND cart_id IN (SELECT id FROM carts WHERE user_id=?)", b.get("quantity"), id, u);
        return cart(h);
    }

    @DeleteMapping("/cart/items/{id}")
    Map<String, Object> delCart(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        db.update("DELETE FROM cart_items WHERE id=? AND cart_id IN (SELECT id FROM carts WHERE user_id=?)", id, u);
        return cart(h);
    }

    @DeleteMapping("/cart")
    Map<String, Object> clearCart(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        db.update("DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE user_id=?)", u);
        return cart(h);
    }

    @GetMapping("/wishlist")
    Map<String, Object> wishlist(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        return ok(db.queryForList("SELECT w.*, p.name, p.price, p.image_url FROM wishlists w JOIN products p ON p.id=w.product_id WHERE w.user_id=?", u));
    }

    @PostMapping("/wishlist/items/{id}")
    Map<String, Object> wish(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        if (db.queryForList("SELECT id FROM wishlists WHERE user_id=? AND product_id=?", u, id).isEmpty()) {
            db.update("INSERT INTO wishlists(user_id, product_id) VALUES(?,?)", u, id);
        }
        return wishlist(h);
    }

    @DeleteMapping("/wishlist/items/{id}")
    Map<String, Object> unwish(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        db.update("DELETE FROM wishlists WHERE user_id=? AND product_id=?", u, id);
        return wishlist(h);
    }

    // ─── Orders, Custom Orders, Reviews, User ─────────────────────────────────

    @PostMapping("/custom-orders")
    Map<String, Object> custom(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        db.update("INSERT INTO custom_orders(user_id, name, email, phone, product, quantity, details) VALUES(?,?,?,?,?,?,?)",
                u, b.get("name"), b.get("email"), b.get("phone"), b.get("product"), b.get("qty"), b.get("details"));
        return ok("Custom order submitted");
    }

    @GetMapping("/orders")
    Map<String, Object> orders(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        return ok(db.queryForList("SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC", u));
    }

    @GetMapping("/orders/{id}")
    Map<String, Object> order(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        return ok(db.queryForMap("SELECT * FROM orders WHERE id=? AND user_id=?", id, u));
    }

    @PostMapping("/orders")
    Map<String, Object> createOrder(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        String no = "MRT-" + System.currentTimeMillis();
        db.update("INSERT INTO orders(user_id, order_number, total, shipping_address) VALUES(?,?,?,?)",
                u, no, b.getOrDefault("total", 0), b.get("shippingAddress"));
        Map<String, Object> created = db.queryForMap("SELECT * FROM orders WHERE order_number=?", no);
        created.put("items", b.getOrDefault("items", List.of()));
        return ok(created);
    }

    @PostMapping("/orders/{id}/cancel")
    Map<String, Object> cancelOrder(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        db.update("UPDATE orders SET status='Cancelled' WHERE id=? AND user_id=?", id, u);
        return order(h, id);
    }

    @GetMapping("/orders/{id}/tracking")
    Map<String, Object> tracking(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        return ok(db.queryForMap("SELECT id, order_number, status, payment_status, created_at FROM orders WHERE id=? AND user_id=?", id, u));
    }

    @PostMapping("/payments/create")
    Map<String, Object> paymentCreate(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        if (auth(h) == null) return fail("Authentication required");
        return ok(Map.of("paymentId", "PAY-" + System.currentTimeMillis(), "status", "CREATED", "amount", b.get("amount")));
    }

    @PostMapping("/payments/verify")
    Map<String, Object> paymentVerify(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        if (auth(h) == null) return fail("Authentication required");
        return ok(Map.of("verified", true));
    }

    @GetMapping("/payments/{orderId}")
    Map<String, Object> payment(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long orderId) {
        if (auth(h) == null) return fail("Authentication required");
        return ok(db.queryForMap("SELECT id, order_number, payment_status, total FROM orders WHERE id=?", orderId));
    }

    @GetMapping("/reviews/product/{id}")
    Map<String, Object> reviews(@PathVariable long id) {
        return ok(db.queryForList(
                "SELECT r.*, TRIM(CONCAT(u.first_name, CASE WHEN u.last_name IS NOT NULL AND u.last_name <> '' THEN CONCAT(' ', u.last_name) ELSE '' END)) AS name " +
                "FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.product_id=? AND r.status='APPROVED'", id));
    }

    @PostMapping("/reviews")
    Map<String, Object> review(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        db.update("INSERT INTO reviews(user_id, product_id, rating, title, body) VALUES(?,?,?,?,?)",
                u, b.get("productId"), b.get("rating"), b.get("title"), b.get("body"));
        return ok("Review submitted");
    }

    @GetMapping("/user/profile")
    Map<String, Object> profile(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        return u == null ? fail("Authentication required") : ok(db.queryForMap(USER_SELECT + " WHERE id=?", u));
    }

    @PutMapping("/user/profile")
    Map<String, Object> profileUpdate(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        String[] parts = splitName(b.get("name"), null);
        db.update("UPDATE users SET first_name=?, last_name=?, phone=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
                parts[0], parts[1], b.get("phone"), u);
        return profile(h);
    }

    @GetMapping("/notifications")
    Map<String, Object> userNotifications(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        return ok(db.queryForList("SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC", u));
    }

    @PatchMapping("/notifications/{id}/read")
    Map<String, Object> userNotificationRead(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        db.update("UPDATE notifications SET read_flag=true WHERE id=? AND user_id=?", id, u);
        return ok("Read");
    }

    @PatchMapping("/notifications/read-all")
    Map<String, Object> userNotificationsReadAll(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        db.update("UPDATE notifications SET read_flag=true WHERE user_id=?", u);
        return ok("All read");
    }

    @GetMapping("/quotations")
    Map<String, Object> userQuotes(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        return ok(db.queryForList("SELECT * FROM quotations WHERE user_id=? ORDER BY created_at DESC", u));
    }

    @GetMapping("/quotations/{id}")
    Map<String, Object> userQuote(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        return ok(db.queryForMap("SELECT * FROM quotations WHERE id=? AND user_id=?", id, u));
    }

    @PostMapping("/quotations/{id}/accept")
    Map<String, Object> acceptQuote(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        db.update("UPDATE quotations SET status='Accepted' WHERE id=? AND user_id=?", id, u);
        return userQuote(h, id);
    }

    // ─── Admin ML Proxy ───────────────────────────────────────────────────────

    @GetMapping("/admin/ml/health")
    ResponseEntity<Map<String, Object>> mlHealth() {
        try {
            @SuppressWarnings("unchecked")
            Map<String, Object> body = mlClient.get().uri("/health").retrieve().body(Map.class);
            return ResponseEntity.ok(Map.of("success", true, "data", body == null ? Map.of() : body));
        } catch (Exception ex) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(fail("ML service unavailable: " + ex.getMessage()));
        }
    }

    @PostMapping("/admin/ml/classify")
    ResponseEntity<Map<String, Object>> mlClassify(@RequestBody Map<String, Object> b) {
        String itemName = b.get("itemName") == null ? "" : String.valueOf(b.get("itemName")).trim();
        if (itemName.isEmpty()) {
            return ResponseEntity.badRequest().body(fail("itemName is required"));
        }
        int topK = 3;
        if (b.get("topK") != null) {
            try {
                topK = Math.max(1, Math.min(10, Integer.parseInt(String.valueOf(b.get("topK")))));
            } catch (NumberFormatException ignored) {
                topK = 3;
            }
        }
        try {
            @SuppressWarnings("unchecked")
            Map<String, Object> body = mlClient.post()
                    .uri("/classify")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("itemName", itemName, "topK", topK))
                    .retrieve()
                    .body(Map.class);
            return ResponseEntity.ok(Map.of("success", true, "data", body == null ? Map.of() : body));
        } catch (Exception ex) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(fail("ML classification service unavailable: " + ex.getMessage()));
        }
    }

    @PostMapping("/admin/ml/classify/batch")
    ResponseEntity<Map<String, Object>> mlClassifyBatch(@RequestBody Map<String, Object> b) {
        try {
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> body = mlClient.post()
                    .uri("/classify/batch")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(b)
                    .retrieve()
                    .body(List.class);
            return ResponseEntity.ok(Map.of("success", true, "data", body == null ? List.of() : body));
        } catch (Exception ex) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(fail("ML batch classification service unavailable: " + ex.getMessage()));
        }
    }

    // ─── Admin Console ────────────────────────────────────────────────────────

    @GetMapping("/admin/dashboard")
    Map<String, Object> dashboard() {
        return ok(Map.of(
                "products", count("products"),
                "orders", count("orders"),
                "customers", count("users"),
                "revenue", db.queryForObject("SELECT COALESCE(SUM(total), 0) FROM orders", Object.class)
        ));
    }

    @GetMapping("/admin/products")
    Map<String, Object> adminProducts() {
        return ok(normList(db.queryForList("SELECT p.*, c.name AS category FROM products p LEFT JOIN categories c ON c.id=p.category_id ORDER BY p.id DESC")));
    }

    private Long resolveCategoryId(Object category) {
        if (category instanceof Number n) return n.longValue();
        if (category != null && !String.valueOf(category).isBlank()) {
            List<Map<String, Object>> matches = db.queryForList("SELECT id FROM categories WHERE LOWER(name)=LOWER(?)", String.valueOf(category).trim());
            if (!matches.isEmpty()) return ((Number) matches.get(0).get("id")).longValue();
        }
        return null;
    }

    @PostMapping("/admin/products")
    Map<String, Object> createProduct(@RequestBody Map<String, Object> b) {
        Long categoryId = resolveCategoryId(b.get("category"));
        db.update(
                "INSERT INTO products(name, category_id, sku, price, original_price, image_url, material, weight, dimensions, description, stock, status, featured, badge, occasion) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                b.get("name"), categoryId, b.get("sku"), b.get("price"), b.get("originalPrice"),
                b.getOrDefault("image", b.get("imageUrl")), b.get("material"), b.get("weight"),
                b.get("dimensions"), b.get("description"), b.getOrDefault("stock", 0),
                String.valueOf(b.getOrDefault("status", "Active")).toUpperCase(Locale.ROOT),
                b.getOrDefault("featured", false), b.get("badge"), b.get("occasion")
        );
        return adminProducts();
    }

    @PutMapping("/admin/products/{id}")
    Map<String, Object> editProduct(@PathVariable long id, @RequestBody Map<String, Object> b) {
        Long categoryId = resolveCategoryId(b.get("category"));
        db.update(
                "UPDATE products SET name=?, category_id=?, sku=?, price=?, original_price=?, image_url=?, material=?, weight=?, dimensions=?, stock=?, description=?, status=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
                b.get("name"), categoryId, b.get("sku"), b.get("price"), b.get("originalPrice"),
                b.getOrDefault("image", b.get("imageUrl")), b.get("material"), b.get("weight"),
                b.get("dimensions"), b.getOrDefault("stock", 0), b.get("description"),
                String.valueOf(b.getOrDefault("status", "ACTIVE")).toUpperCase(Locale.ROOT), id
        );
        return product(id);
    }

    @DeleteMapping("/admin/products/{id}")
    Map<String, Object> removeProduct(@PathVariable long id) {
        db.update("DELETE FROM product_images WHERE product_id=?", id);
        db.update("DELETE FROM products WHERE id=?", id);
        return ok("Deleted");
    }

    @PatchMapping("/admin/products/{id}/status")
    Map<String, Object> status(@PathVariable long id, @RequestBody Map<String, Object> b) {
        db.update("UPDATE products SET status=? WHERE id=?", b.get("status"), id);
        return product(id);
    }

    @PostMapping("/admin/products/{id}/images")
    Map<String, Object> addImage(@PathVariable long id, @RequestBody Map<String, Object> b) {
        db.update("INSERT INTO product_images(product_id, image_url, sort_order) VALUES(?,?,?)", id, b.get("imageUrl"), b.getOrDefault("sortOrder", 0));
        return images(id);
    }

    @DeleteMapping("/admin/products/{id}/images/{imageId}")
    Map<String, Object> removeImage(@PathVariable long id, @PathVariable long imageId) {
        db.update("DELETE FROM product_images WHERE id=? AND product_id=?", imageId, id);
        return images(id);
    }

    @GetMapping("/admin/categories")
    Map<String, Object> adminCats() {
        return ok(normList(db.queryForList("SELECT c.*, COUNT(p.id) AS product_count FROM categories c LEFT JOIN products p ON p.category_id=c.id GROUP BY c.id ORDER BY c.name")));
    }

    @PostMapping("/admin/categories")
    Map<String, Object> addCat(@RequestBody Map<String, Object> b) {
        db.update("INSERT INTO categories(name, image_url, description) VALUES(?,?,?)", b.get("name"), b.get("imageUrl"), b.get("description"));
        return adminCats();
    }

    @PutMapping("/admin/categories/{id}")
    Map<String, Object> editCat(@PathVariable long id, @RequestBody Map<String, Object> b) {
        db.update("UPDATE categories SET name=?, image_url=?, description=?, active=? WHERE id=?", b.get("name"), b.get("imageUrl"), b.get("description"), b.getOrDefault("active", true), id);
        return adminCats();
    }

    @DeleteMapping("/admin/categories/{id}")
    Map<String, Object> removeCat(@PathVariable long id) {
        db.update("DELETE FROM categories WHERE id=?", id);
        return ok("Deleted");
    }

    @GetMapping("/admin/inventory")
    Map<String, Object> inventory() {
        return ok(db.queryForList("SELECT id, name, stock, status FROM products ORDER BY stock"));
    }

    @GetMapping("/admin/inventory/low-stock")
    Map<String, Object> low() {
        return ok(db.queryForList("SELECT id, name, stock FROM products WHERE stock<=10 ORDER BY stock"));
    }

    @GetMapping("/admin/orders")
    Map<String, Object> allOrders() {
        return ok(db.queryForList("SELECT * FROM orders ORDER BY created_at DESC"));
    }

    @PatchMapping("/admin/orders/{id}/status")
    Map<String, Object> orderStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        db.update("UPDATE orders SET status=? WHERE id=?", b.get("status"), id);
        return ok("Updated");
    }

    @PatchMapping("/admin/orders/{id}/payment")
    Map<String, Object> payStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        db.update("UPDATE orders SET payment_status=? WHERE id=?", b.get("paymentStatus"), id);
        return ok("Updated");
    }

    @GetMapping("/admin/customers")
    Map<String, Object> customers() {
        return ok(db.queryForList(USER_SELECT + " ORDER BY id DESC"));
    }

    @GetMapping("/admin/custom-orders")
    Map<String, Object> adminCustom() {
        return ok(db.queryForList("SELECT * FROM custom_orders ORDER BY created_at DESC"));
    }

    @GetMapping("/admin/quotations")
    Map<String, Object> quotes() {
        return ok(db.queryForList("SELECT * FROM quotations ORDER BY created_at DESC"));
    }

    @GetMapping("/admin/reviews")
    Map<String, Object> adminReviews() {
        return ok(db.queryForList("SELECT * FROM reviews ORDER BY created_at DESC"));
    }

    @GetMapping("/admin/offers")
    Map<String, Object> offers() {
        return ok(db.queryForList("SELECT * FROM offers ORDER BY id DESC"));
    }

    @GetMapping("/admin/notifications")
    Map<String, Object> notifications() {
        return ok(db.queryForList("SELECT * FROM notifications ORDER BY created_at DESC"));
    }

    @GetMapping("/admin/users")
    Map<String, Object> admins() {
        return ok(db.queryForList(USER_SELECT + " ORDER BY id DESC"));
    }

    @GetMapping("/admin/settings")
    Map<String, Object> settings() {
        return ok(db.queryForList("SELECT * FROM admin_settings"));
    }

    @GetMapping("/admin/activity-log")
    Map<String, Object> activity() {
        return ok(db.queryForList("SELECT * FROM activity_log ORDER BY created_at DESC"));
    }

    @GetMapping("/admin/analytics/overview")
    Map<String, Object> overview() {
        return dashboard();
    }

    @GetMapping("/admin/analytics/revenue")
    Map<String, Object> ar() {
        return ok(db.queryForList("SELECT CAST(created_at AS DATE) AS report_date, SUM(total) AS revenue FROM orders GROUP BY CAST(created_at AS DATE) ORDER BY report_date DESC"));
    }

    @GetMapping("/admin/analytics/orders")
    Map<String, Object> ao() {
        return ok(db.queryForList("SELECT status, COUNT(*) AS count FROM orders GROUP BY status"));
    }

    @GetMapping("/admin/analytics/products")
    Map<String, Object> ap() {
        return ok(db.queryForList("SELECT id, name, stock, rating, review_count FROM products"));
    }

    @GetMapping("/admin/analytics/customers")
    Map<String, Object> ac() {
        return ok(db.queryForList(
                "SELECT u.id, TRIM(CONCAT(u.first_name, CASE WHEN u.last_name IS NOT NULL AND u.last_name <> '' THEN CONCAT(' ', u.last_name) ELSE '' END)) AS name, " +
                "COUNT(o.id) AS orders, COALESCE(SUM(o.total), 0) AS total_spent " +
                "FROM users u LEFT JOIN orders o ON o.user_id=u.id GROUP BY u.id, u.first_name, u.last_name"));
    }

    @GetMapping("/admin/orders/{id}")
    Map<String, Object> adminOrder(@PathVariable long id) {
        return ok(db.queryForMap("SELECT * FROM orders WHERE id=?", id));
    }

    @PostMapping("/admin/orders/{id}/refund")
    Map<String, Object> refund(@PathVariable long id) {
        db.update("UPDATE orders SET status='Returned', payment_status='Refunded' WHERE id=?", id);
        return adminOrder(id);
    }

    @GetMapping("/admin/custom-orders/{id}")
    Map<String, Object> adminCustomOne(@PathVariable long id) {
        return ok(db.queryForMap("SELECT * FROM custom_orders WHERE id=?", id));
    }

    @PatchMapping("/admin/custom-orders/{id}/status")
    Map<String, Object> customStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        db.update("UPDATE custom_orders SET status=? WHERE id=?", b.get("status"), id);
        return adminCustomOne(id);
    }

    @PostMapping("/admin/custom-orders/{id}/quote")
    Map<String, Object> customQuote(@PathVariable long id, @RequestBody Map<String, Object> b) {
        db.update("INSERT INTO quotations(custom_order_id, amount, notes, status) VALUES(?,?,?,'Sent')", id, b.get("amount"), b.get("notes"));
        db.update("UPDATE custom_orders SET status='Quoted' WHERE id=?", id);
        return ok("Quotation sent");
    }

    @GetMapping("/admin/reviews/{id}")
    Map<String, Object> adminReview(@PathVariable long id) {
        return ok(db.queryForMap("SELECT * FROM reviews WHERE id=?", id));
    }

    @PatchMapping("/admin/reviews/{id}/status")
    Map<String, Object> adminReviewStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        db.update("UPDATE reviews SET status=? WHERE id=?", b.get("status"), id);
        return adminReview(id);
    }

    @DeleteMapping("/admin/reviews/{id}")
    Map<String, Object> adminReviewDelete(@PathVariable long id) {
        db.update("DELETE FROM reviews WHERE id=?", id);
        return ok("Deleted");
    }

    @PostMapping("/admin/offers")
    Map<String, Object> adminOfferCreate(@RequestBody Map<String, Object> b) {
        db.update("INSERT INTO offers(code, title, discount_type, discount_value, active) VALUES(?,?,?,?,?)",
                b.get("code"), b.get("title"), b.get("discountType"), b.get("discountValue"), b.getOrDefault("active", true));
        return offers();
    }

    @PutMapping("/admin/offers/{id}")
    Map<String, Object> adminOfferUpdate(@PathVariable long id, @RequestBody Map<String, Object> b) {
        db.update("UPDATE offers SET code=?, title=?, discount_type=?, discount_value=?, active=? WHERE id=?",
                b.get("code"), b.get("title"), b.get("discountType"), b.get("discountValue"), b.getOrDefault("active", true), id);
        return offers();
    }

    @DeleteMapping("/admin/offers/{id}")
    Map<String, Object> adminOfferDelete(@PathVariable long id) {
        db.update("DELETE FROM offers WHERE id=?", id);
        return ok("Deleted");
    }

    @PatchMapping("/admin/offers/{id}/status")
    Map<String, Object> adminOfferStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        db.update("UPDATE offers SET active=? WHERE id=?", b.get("active"), id);
        return offers();
    }

    @PatchMapping("/admin/notifications/{id}/read")
    Map<String, Object> adminNotificationRead(@PathVariable long id) {
        db.update("UPDATE notifications SET read_flag=true WHERE id=?", id);
        return ok("Read");
    }

    @PatchMapping("/admin/notifications/read-all")
    Map<String, Object> adminNotificationsReadAll() {
        db.update("UPDATE notifications SET read_flag=true");
        return ok("All read");
    }

    @PostMapping("/admin/users")
    Map<String, Object> adminUserCreate(@RequestBody Map<String, Object> b) {
        String email = String.valueOf(b.get("email")).trim().toLowerCase(Locale.ROOT);
        String[] parts = splitName(b.get("name"), email);
        db.update("INSERT INTO users(first_name, last_name, email, password_hash, role, email_verified, account_locked) VALUES(?,?,?,?,?,true,false)",
                parts[0], parts[1], email, enc.encode(String.valueOf(b.get("password"))), b.getOrDefault("role", "STAFF"));
        return admins();
    }

    @PutMapping("/admin/users/{id}")
    Map<String, Object> adminUserUpdate(@PathVariable long id, @RequestBody Map<String, Object> b) {
        String[] parts = splitName(b.get("name"), null);
        db.update("UPDATE users SET first_name=?, last_name=?, email=?, role=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
                parts[0], parts[1], b.get("email"), b.get("role"), id);
        return admins();
    }

    @DeleteMapping("/admin/users/{id}")
    Map<String, Object> adminUserDelete(@PathVariable long id) {
        db.update("DELETE FROM users WHERE id=?", id);
        return ok("Deleted");
    }

    @PatchMapping("/admin/users/{id}/status")
    Map<String, Object> adminUserStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        boolean locked = !"ACTIVE".equalsIgnoreCase(String.valueOf(b.get("status")));
        db.update("UPDATE users SET account_locked=? WHERE id=?", locked, id);
        return admins();
    }

    @PutMapping("/admin/settings")
    Map<String, Object> adminSettingsSave(@RequestBody Map<String, Object> b) {
        b.forEach((k, v) -> db.update("MERGE INTO admin_settings(setting_key, setting_value) KEY(setting_key) VALUES(?,?)", k, String.valueOf(v)));
        return settings();
    }

    @PutMapping("/admin/settings/password")
    Map<String, Object> adminPassword(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        db.update("UPDATE users SET password_hash=? WHERE id=?", enc.encode(String.valueOf(b.get("newPassword"))), u);
        return ok("Password updated");
    }

    @GetMapping("/admin/dashboard/revenue")
    Map<String, Object> dashboardRevenue() {
        return ar();
    }

    @GetMapping("/admin/dashboard/orders")
    Map<String, Object> dashboardOrders() {
        return ao();
    }

    @GetMapping("/admin/dashboard/categories")
    Map<String, Object> dashboardCategories() {
        return ok(db.queryForList("SELECT c.id, c.name, COUNT(p.id) AS product_count FROM categories c LEFT JOIN products p ON p.category_id=c.id GROUP BY c.id, c.name ORDER BY product_count DESC"));
    }

    @GetMapping("/admin/customers/{id}")
    Map<String, Object> customer(@PathVariable long id) {
        return ok(db.queryForMap(USER_SELECT + " WHERE id=?", id));
    }

    @GetMapping("/admin/customers/{id}/orders")
    Map<String, Object> customerOrders(@PathVariable long id) {
        return ok(db.queryForList("SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC", id));
    }

    @PatchMapping("/admin/customers/{id}/status")
    Map<String, Object> customerStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        boolean locked = !"ACTIVE".equalsIgnoreCase(String.valueOf(b.get("status")));
        db.update("UPDATE users SET account_locked=? WHERE id=?", locked, id);
        return customer(id);
    }

    @GetMapping("/admin/quotations/{id}")
    Map<String, Object> adminQuotation(@PathVariable long id) {
        return ok(db.queryForMap("SELECT * FROM quotations WHERE id=?", id));
    }

    @PostMapping("/admin/quotations")
    Map<String, Object> adminQuotationCreate(@RequestBody Map<String, Object> b) {
        db.update("INSERT INTO quotations(custom_order_id, user_id, amount, notes, status) VALUES(?,?,?,?,?)",
                b.get("customOrderId"), b.get("userId"), b.get("amount"), b.get("notes"), b.getOrDefault("status", "Draft"));
        return quotes();
    }

    @PutMapping("/admin/quotations/{id}")
    Map<String, Object> adminQuotationUpdate(@PathVariable long id, @RequestBody Map<String, Object> b) {
        db.update("UPDATE quotations SET amount=?, notes=?, status=? WHERE id=?",
                b.get("amount"), b.get("notes"), b.getOrDefault("status", "Draft"), id);
        return adminQuotation(id);
    }

    @PatchMapping("/admin/quotations/{id}/status")
    Map<String, Object> adminQuotationStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        db.update("UPDATE quotations SET status=? WHERE id=?", b.get("status"), id);
        return adminQuotation(id);
    }

    private long count(String t) {
        return Optional.ofNullable(db.queryForObject("SELECT COUNT(*) FROM " + t, Long.class)).orElse(0L);
    }
}

/** Enforces server-side authorization for every admin API route. */
@Configuration
class AdminApiAuthorizationConfig implements WebMvcConfigurer {
    private final JdbcTemplate db;

    AdminApiAuthorizationConfig(JdbcTemplate db) {
        this.db = db;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
                if ("OPTIONS".equalsIgnoreCase(request.getMethod())) return true;
                if (!request.getRequestURI().startsWith(request.getContextPath() + "/api/admin/")) return true;
                String header = request.getHeader("Authorization");
                String token = header != null && header.startsWith("Bearer ") ? header.substring(7).trim() : "";
                Long userId = MrtController.tokens.get(token);
                if (userId == null) {
                    response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                    response.setContentType("application/json");
                    response.getWriter().write("{\"success\":false,\"message\":\"Authentication required\"}");
                    return false;
                }
                List<Map<String, Object>> rows = db.queryForList("SELECT role, account_locked FROM users WHERE id=?", userId);
                if (rows.isEmpty() || Boolean.TRUE.equals(rows.get(0).get("account_locked"))) {
                    response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                    response.setContentType("application/json");
                    response.getWriter().write("{\"success\":false,\"message\":\"Authentication required\"}");
                    return false;
                }
                String role = rows.get(0).get("role") == null ? "" : String.valueOf(rows.get(0).get("role")).trim().toUpperCase(Locale.ROOT);
                if (!role.equals("ADMIN") && !role.equals("SUPER_ADMIN")) {
                    response.setStatus(HttpServletResponse.SC_FORBIDDEN);
                    response.setContentType("application/json");
                    response.getWriter().write("{\"success\":false,\"message\":\"Admin role required\"}");
                    return false;
                }
                return true;
            }
        });
    }
}
