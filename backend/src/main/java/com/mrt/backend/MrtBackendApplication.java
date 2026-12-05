package com.mrt.backend;

import com.mongodb.client.gridfs.model.GridFSFile;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.bson.Document;
import org.bson.types.ObjectId;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.gateway.server.mvc.filter.BeforeFilterFunctions;
import org.springframework.cloud.gateway.server.mvc.handler.GatewayRouterFunctions;
import org.springframework.cloud.gateway.server.mvc.handler.HandlerFunctions;
import org.springframework.cloud.gateway.server.mvc.predicate.GatewayRequestPredicates;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.InputStreamResource;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.data.mongodb.gridfs.GridFsResource;
import org.springframework.data.mongodb.gridfs.GridFsTemplate;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.web.filter.CorsFilter;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.function.RouterFunction;
import org.springframework.web.servlet.function.ServerResponse;

import javax.crypto.SecretKey;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.TimeUnit;

@SpringBootApplication
@Import(in.mrt.DataSeeder.class)
public class MrtBackendApplication {
    public static void main(String[] args) {
        String mongoUri = resolveMongoUri();
        if (mongoUri == null || mongoUri.isBlank()) {
            throw new IllegalStateException(
                    "MONGODB_URI is required! Set $env:MONGODB_URI=\"mongodb+srv://...\" or add MONGODB_URI=... to .env before running the backend."
            );
        }
        String normalizedUri = normalizeMongoUri(mongoUri);
        SpringApplication app = new SpringApplication(MrtBackendApplication.class);
        app.setDefaultProperties(Map.of(
                "spring.data.mongodb.uri", normalizedUri,
                "spring.data.mongodb.database", "mrt_metal_mart",
                "spring.servlet.multipart.enabled", "true"
        ));
        app.run(args);
    }

    private static String resolveMongoUri() {
        String envUri = System.getenv("MONGODB_URI");
        if (envUri != null && !envUri.isBlank()) return stripQuotes(envUri);
        String sysProp = System.getProperty("spring.data.mongodb.uri");
        if (sysProp != null && !sysProp.isBlank()) return stripQuotes(sysProp);

        for (Path p : List.of(Path.of(".env"), Path.of("..", ".env"), Path.of("backend", ".env"))) {
            if (Files.isRegularFile(p)) {
                try {
                    for (String line : Files.readAllLines(p, StandardCharsets.UTF_8)) {
                        String trimmed = line.replace("\uFEFF", "").trim();
                        if (trimmed.startsWith("MONGODB_URI=")) {
                            String val = stripQuotes(trimmed.substring("MONGODB_URI=".length()).trim());
                            if (!val.isEmpty()) return val;
                        }
                    }
                } catch (IOException ignored) {
                }
            }
        }
        return null;
    }

    private static String stripQuotes(String s) {
        String out = s.trim();
        if ((out.startsWith("\"") && out.endsWith("\"")) || (out.startsWith("'") && out.endsWith("'"))) {
            return out.substring(1, out.length() - 1).trim();
        }
        return out;
    }

    static String normalizeMongoUri(String raw) {
        String uri = stripQuotes(raw);
        String query = "";
        int qIdx = uri.indexOf('?');
        if (qIdx >= 0) {
            query = uri.substring(qIdx);
            uri = uri.substring(0, qIdx);
        }
        int schemeEnd = uri.indexOf("://");
        int slashAfterHost = schemeEnd >= 0 ? uri.indexOf('/', schemeEnd + 3) : -1;
        if (slashAfterHost < 0) {
            uri = uri + "/mrt_metal_mart";
        } else if (slashAfterHost == uri.length() - 1) {
            uri = uri + "mrt_metal_mart";
        }
        if (query.isEmpty() && uri.startsWith("mongodb+srv://")) {
            query = "?retryWrites=true&w=majority";
        }
        return uri + query;
    }

    @Bean
    RestClient.Builder gatewayRestClientBuilder() {
        return RestClient.builder().requestFactory(new SimpleClientHttpRequestFactory());
    }

    @Bean
    RouterFunction<ServerResponse> mlGatewayRoutes(
            @Value("${mrt.ml.base-url:http://127.0.0.1:8000}") String mlUrl
    ) {
        return GatewayRouterFunctions.route("ml-service")
                .route(GatewayRequestPredicates.path("/api/admin/ml/**"), HandlerFunctions.http(mlUrl.replaceAll("/+$", "")))
                .before(BeforeFilterFunctions.stripPrefix(3))
                .build();
    }

    @Bean
    CorsFilter corsFilter(@Value("${mrt.cors-origins:http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://localhost:8443,http://127.0.0.1:8443,http://localhost:3000,http://127.0.0.1:3000}") String origins) {
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowedOrigins(Arrays.stream(origins.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList());
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("*"));
        config.setAllowCredentials(true);
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", config);
        return new CorsFilter(source);
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    SecurityFilterChain security(HttpSecurity h) throws Exception {
        return h.csrf(c -> c.disable())
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        .anyRequest().permitAll())
                .build();
    }
}

@Component
class JwtHelper {
    private final SecretKey key;
    private final long expirationMs;

    JwtHelper(
            @Value("${mrt.jwt.secret}") String secret,
            @Value("${mrt.jwt.expiration-ms:86400000}") long expirationMs
    ) {
        String padded = secret == null ? "" : secret;
        while (padded.length() < 32) {
            padded = padded + "0";
        }
        this.key = Keys.hmacShaKeyFor(padded.getBytes(StandardCharsets.UTF_8));
        this.expirationMs = expirationMs;
    }

    String createToken(long userId, String email, String role, String name) {
        Date now = new Date();
        Date exp = new Date(now.getTime() + expirationMs);
        return Jwts.builder()
                .subject(String.valueOf(userId))
                .claim("email", email)
                .claim("role", role)
                .claim("name", name)
                .issuedAt(now)
                .expiration(exp)
                .signWith(key)
                .compact();
    }

    Claims parse(String header) {
        if (header == null || !header.startsWith("Bearer ")) return null;
        try {
            String token = header.substring(7).trim();
            return Jwts.parser().verifyWith(key).build().parseSignedClaims(token).getPayload();
        } catch (Exception ignored) {
            return null;
        }
    }

    Long extractUserId(String header) {
        Claims c = parse(header);
        if (c == null || c.getSubject() == null) return null;
        try {
            return Long.parseLong(c.getSubject());
        } catch (NumberFormatException ignored) {
            return null;
        }
    }
}

@RestController
@RequestMapping("/api")
class MrtController {
    private static final Set<String> ALLOWED_IMAGE_TYPES = Set.of(
            "image/png", "image/jpeg", "image/jpg", "image/webp"
    );

    private final MongoTemplate mongo;
    private final GridFsTemplate gridFs;
    private final PasswordEncoder enc;
    private final JwtHelper jwt;
    private final String adminEmail;
    private final String adminPassword;

    MrtController(
            MongoTemplate mongo,
            GridFsTemplate gridFs,
            PasswordEncoder enc,
            JwtHelper jwt,
            @Value("${mrt.admin-email}") String adminEmail,
            @Value("${mrt.admin-password}") String adminPassword
    ) {
        this.mongo = mongo;
        this.gridFs = gridFs;
        this.enc = enc;
        this.jwt = jwt;
        this.adminEmail = adminEmail;
        this.adminPassword = adminPassword;
    }

    private long nextSeq(String seq) {
        Document counter = mongo.findAndModify(
                Query.query(Criteria.where("_id").is(seq)),
                new Update().inc("seq", 1L),
                FindAndModifyOptions.options().returnNew(true).upsert(true),
                Document.class,
                "counters"
        );
        return counter == null ? 1L : ((Number) counter.get("seq")).longValue();
    }

    private Map<String, Object> ok(Object d) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("success", true);
        out.put("data", d);
        return out;
    }

    private Map<String, Object> fail(String m) {
        return Map.of("success", false, "message", m);
    }

    private Long auth(String h) {
        return jwt.extractUserId(h);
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

    private Map<String, Object> sanitizeUser(Document u) {
        if (u == null) return null;
        Map<String, Object> m = new LinkedHashMap<>();
        String first = u.getString("first_name");
        String last = u.getString("last_name");
        String name = (first == null ? "" : first) + (last != null && !last.isBlank() ? " " + last : "");
        m.put("id", u.get("id"));
        m.put("first_name", first);
        m.put("last_name", last);
        m.put("name", name.trim());
        m.put("email", u.getString("email"));
        m.put("phone", u.getString("phone"));
        m.put("role", u.getString("role"));
        m.put("status", Boolean.TRUE.equals(u.getBoolean("account_locked")) ? "SUSPENDED" : "ACTIVE");
        m.put("created_at", u.get("created_at"));
        return m;
    }

    private Map<String, Object> toCleanMap(Document doc) {
        if (doc == null) return null;
        Map<String, Object> m = new LinkedHashMap<>(doc);
        m.remove("_id");
        return m;
    }

    private List<Map<String, Object>> toCleanList(List<Document> docs) {
        return docs.stream().map(this::toCleanMap).toList();
    }

    private String categoryName(Object categoryIdObj) {
        if (!(categoryIdObj instanceof Number n)) return null;
        Document cat = mongo.findOne(Query.query(Criteria.where("id").is(n.longValue())), Document.class, "categories");
        return cat == null ? null : cat.getString("name");
    }

    private List<Map<String, Object>> enrichProducts(List<Document> docs) {
        Map<Long, String> catNames = new HashMap<>();
        for (Document c : mongo.findAll(Document.class, "categories")) {
            Object cid = c.get("id");
            if (cid instanceof Number n) {
                catNames.put(n.longValue(), c.getString("name"));
            }
        }
        return docs.stream().map(d -> {
            Map<String, Object> m = toCleanMap(d);
            Object cid = m.get("category_id");
            String resolved = cid instanceof Number n ? catNames.get(n.longValue()) : null;
            m.put("category", resolved != null ? resolved : m.get("category_name"));
            return m;
        }).toList();
    }

    private Map<String, Object> enrichProduct(Document d) {
        if (d == null) return null;
        Map<String, Object> m = toCleanMap(d);
        String resolved = categoryName(m.get("category_id"));
        m.put("category", resolved != null ? resolved : m.get("category_name"));
        return m;
    }

    private long toLong(Object v) {
        return Long.parseLong(String.valueOf(v));
    }

    private double toDouble(Object v) {
        if (v == null || String.valueOf(v).isBlank()) return 0.0;
        return Double.parseDouble(String.valueOf(v));
    }

    private void recordActivity(String user, String action, String type) {
        try {
            long id = nextSeq("activity_log");
            String now = Instant.now().toString();
            mongo.save(new Document("_id", id).append("id", id)
                    .append("user", user != null ? user : "System")
                    .append("action", action)
                    .append("type", type != null ? type : "update")
                    .append("time", now)
                    .append("created_at", now), "activity_log");
        } catch (Exception ignored) {
        }
    }

    private void createNotification(Long userId, String type, String message) {
        createRichNotification(userId, "ADMIN", type, null, message, Map.of());
    }

    private void createRichNotification(Long userId, String audience, String type, String title, String message, Map<String, Object> extra) {
        try {
            long id = nextSeq("notifications");
            String now = Instant.now().toString();
            Document doc = new Document("_id", id).append("id", id)
                    .append("user_id", userId)
                    .append("audience", audience != null ? audience : "ADMIN")
                    .append("type", type != null ? type : "🔔")
                    .append("title", title)
                    .append("message", message)
                    .append("msg", message)
                    .append("read_flag", false)
                    .append("read", false)
                    .append("time", now)
                    .append("created_at", now);
            if (extra != null) {
                extra.forEach((k, v) -> {
                    if (v != null) doc.put(k, v);
                });
            }
            mongo.save(doc, "notifications");
        } catch (Exception ignored) {
        }
    }

    private Long resolveUserIdByEmail(Object emailObj) {
        if (emailObj == null) return null;
        String email = String.valueOf(emailObj).trim().toLowerCase(Locale.ROOT);
        if (email.isEmpty()) return null;
        Document user = mongo.findOne(
                Query.query(Criteria.where("email").regex("^" + java.util.regex.Pattern.quote(email) + "$", "i")),
                Document.class,
                "users"
        );
        return (user != null && user.get("id") instanceof Number n) ? n.longValue() : null;
    }

    private Map<String, Object> enrichQuotation(Document q) {
        if (q == null) return null;
        Map<String, Object> m = toCleanMap(q);
        Object coId = m.get("custom_order_id");
        if (coId instanceof Number n) {
            Document co = mongo.findOne(Query.query(Criteria.where("id").is(n.longValue())), Document.class, "custom_orders");
            if (co != null) {
                m.putIfAbsent("product", co.get("product"));
                m.putIfAbsent("quantity", co.get("quantity"));
                m.putIfAbsent("customer_name", co.get("name"));
                m.putIfAbsent("customer_email", co.get("email"));
                m.put("custom_order_details", co.get("details"));
                m.put("custom_order_status", co.get("status"));
            }
        }
        return m;
    }

    private boolean ownsQuotation(Document q, Long userId, String userEmail) {
        if (q == null || userId == null) return false;
        if (q.get("user_id") instanceof Number n && n.longValue() == userId) return true;
        String qEmail = q.getString("customer_email");
        if (qEmail != null && userEmail != null && qEmail.equalsIgnoreCase(userEmail)) return true;
        if (q.get("custom_order_id") instanceof Number coId) {
            Document co = mongo.findOne(Query.query(Criteria.where("id").is(coId.longValue())), Document.class, "custom_orders");
            if (co != null) {
                if (co.get("user_id") instanceof Number n && n.longValue() == userId) return true;
                String coEmail = co.getString("email");
                if (coEmail != null && userEmail != null && coEmail.equalsIgnoreCase(userEmail)) return true;
            }
        }
        return false;
    }

    private void recomputeProductRating(long productId) {
        List<Document> approved = mongo.find(
                Query.query(Criteria.where("product_id").is(productId).and("status").is("APPROVED")),
                Document.class,
                "reviews"
        );
        double avg = approved.isEmpty() ? 0.0 : approved.stream()
                .mapToDouble(r -> toDouble(r.get("rating"))).average().orElse(0.0);
        double rounded = Math.round(avg * 10.0) / 10.0;
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(productId)),
                new Update().set("rating", rounded).set("review_count", approved.size()),
                "products"
        );
    }

    // ─── Health & MongoDB Status ──────────────────────────────────────────────

    @GetMapping("/health")
    ResponseEntity<Map<String, Object>> health() {
        try {
            mongo.getDb().runCommand(new Document("ping", 1));
            return ResponseEntity.ok(ok(Map.of(
                    "status", "UP",
                    "mongodb", "CONNECTED",
                    "database", mongo.getDb().getName(),
                    "timestamp", Instant.now().toString()
            )));
        } catch (Exception ex) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(Map.of(
                    "success", false,
                    "message", "MongoDB connection failed: " + ex.getMessage(),
                    "data", Map.of("status", "DOWN", "mongodb", "DISCONNECTED")
            ));
        }
    }

    // ─── Store Config ─────────────────────────────────────────────────────────

    @GetMapping("/store/config")
    Map<String, Object> storeConfig() {
        Document cfg = mongo.findOne(Query.query(Criteria.where("_id").is("default")), Document.class, "store_config");
        if (cfg == null) {
            return ok(Map.of(
                    "storeName", "MRT Metal Mart",
                    "currency", "INR",
                    "currencySymbol", "₹",
                    "paymentMethods", List.of("Visa", "Mastercard", "UPI", "Paytm", "NetBanking")
            ));
        }
        return ok(toCleanMap(cfg));
    }

    // ─── CMS & UI/UX Theme ────────────────────────────────────────────────────

    @GetMapping("/cms/theme")
    Map<String, Object> publicCmsTheme() {
        Document theme = mongo.findOne(Query.query(Criteria.where("_id").is("default")), Document.class, "site_theme");
        return ok(theme == null ? Map.of() : toCleanMap(theme));
    }

    @GetMapping("/cms/pages/{slug}")
    Map<String, Object> publicCmsPage(
            @PathVariable String slug,
            @RequestParam(required = false) String preview,
            @RequestHeader(value = "Authorization", required = false) String authHeader
    ) {
        Document page = mongo.findOne(Query.query(Criteria.where("slug").is(slug)), Document.class, "cms_pages");
        if (page == null) return fail("Page not found");
        Map<String, Object> out = toCleanMap(page);
        boolean wantDraft = "draft".equalsIgnoreCase(preview) && isAdminToken(authHeader);
        Object activeSections = wantDraft
                ? out.getOrDefault("sections", List.of())
                : out.getOrDefault("publishedSections", out.getOrDefault("sections", List.of()));
        out.put("sections", activeSections);
        out.remove("publishedSections");
        return ok(out);
    }

    private boolean isAdminToken(String authHeader) {
        Long uid = jwt.extractUserId(authHeader);
        if (uid == null) return false;
        Document user = mongo.findOne(Query.query(Criteria.where("id").is(uid)), Document.class, "users");
        if (user == null || Boolean.TRUE.equals(user.getBoolean("account_locked"))) return false;
        String role = String.valueOf(user.getString("role")).toUpperCase(Locale.ROOT);
        return "ADMIN".equals(role) || "SUPER_ADMIN".equals(role);
    }

    @GetMapping("/admin/cms/theme")
    Map<String, Object> adminCmsTheme() {
        return publicCmsTheme();
    }

    @PutMapping("/admin/cms/theme")
    Map<String, Object> adminSaveCmsTheme(@RequestBody Map<String, Object> b) {
        Document theme = new Document(b);
        theme.put("_id", "default");
        theme.put("updatedAt", Instant.now().toString());
        mongo.save(theme, "site_theme");
        return ok(toCleanMap(theme));
    }

    @GetMapping("/admin/cms/pages")
    Map<String, Object> adminCmsPages() {
        List<Document> pages = mongo.find(new Query().with(Sort.by(Sort.Order.asc("slug"))), Document.class, "cms_pages");
        return ok(toCleanList(pages));
    }

    @GetMapping("/admin/cms/pages/{slug}")
    Map<String, Object> adminCmsPage(@PathVariable String slug) {
        Document page = mongo.findOne(Query.query(Criteria.where("slug").is(slug)), Document.class, "cms_pages");
        return page == null ? fail("Page not found") : ok(toCleanMap(page));
    }

    @PutMapping("/admin/cms/pages/{slug}")
    Map<String, Object> adminSaveCmsPage(@PathVariable String slug, @RequestBody Map<String, Object> b) {
        Document existing = mongo.findOne(Query.query(Criteria.where("slug").is(slug)), Document.class, "cms_pages");
        Document doc = existing != null ? new Document(existing) : new Document("_id", slug).append("slug", slug);
        if (b.containsKey("title")) doc.put("title", b.get("title"));
        if (b.containsKey("seoTitle")) doc.put("seoTitle", b.get("seoTitle"));
        if (b.containsKey("seoDescription")) doc.put("seoDescription", b.get("seoDescription"));
        if (b.containsKey("sections")) doc.put("sections", b.get("sections"));
        doc.put("status", "DRAFT");
        doc.put("updatedAt", Instant.now().toString());
        mongo.save(doc, "cms_pages");
        return ok(toCleanMap(doc));
    }

    @PostMapping("/admin/cms/pages/{slug}/publish")
    Map<String, Object> adminPublishCmsPage(@PathVariable String slug) {
        Document page = mongo.findOne(Query.query(Criteria.where("slug").is(slug)), Document.class, "cms_pages");
        if (page == null) return fail("Page not found");
        Object sections = page.getOrDefault("sections", List.of());
        page.put("publishedSections", sections);
        page.put("status", "PUBLISHED");
        page.put("updatedAt", Instant.now().toString());
        mongo.save(page, "cms_pages");

        long revId = nextSeq("cms_revisions");
        Document rev = new Document("_id", revId)
                .append("id", revId)
                .append("slug", slug)
                .append("title", page.get("title"))
                .append("sections", sections)
                .append("publishedAt", Instant.now().toString());
        mongo.save(rev, "cms_revisions");

        return ok(toCleanMap(page));
    }

    @GetMapping("/admin/cms/pages/{slug}/revisions")
    Map<String, Object> adminCmsRevisions(@PathVariable String slug) {
        Query q = Query.query(Criteria.where("slug").is(slug)).with(Sort.by(Sort.Order.desc("id")));
        return ok(toCleanList(mongo.find(q, Document.class, "cms_revisions")));
    }

    @PostMapping("/admin/cms/pages/{slug}/rollback/{revisionId}")
    Map<String, Object> adminRollbackCmsPage(@PathVariable String slug, @PathVariable long revisionId) {
        Document rev = mongo.findOne(
                Query.query(Criteria.where("id").is(revisionId).and("slug").is(slug)),
                Document.class,
                "cms_revisions"
        );
        if (rev == null) return fail("Revision not found");
        Document page = mongo.findOne(Query.query(Criteria.where("slug").is(slug)), Document.class, "cms_pages");
        if (page == null) return fail("Page not found");
        Object sections = rev.getOrDefault("sections", List.of());
        page.put("sections", sections);
        page.put("publishedSections", sections);
        page.put("status", "PUBLISHED");
        page.put("updatedAt", Instant.now().toString());
        mongo.save(page, "cms_pages");
        return ok(toCleanMap(page));
    }

    // ─── Auth ─────────────────────────────────────────────────────────────────

    @PostMapping("/auth/register")
    Map<String, Object> register(@RequestBody Map<String, Object> b) {
        String e = String.valueOf(b.get("email")).trim().toLowerCase(Locale.ROOT);
        if (mongo.exists(Query.query(Criteria.where("email").is(e)), "users")) {
            return fail("Email already registered");
        }
        String[] parts = splitName(b.get("name"), e);
        long id = nextSeq("users");
        Document user = new Document("_id", id)
                .append("id", id)
                .append("first_name", parts[0])
                .append("last_name", parts[1])
                .append("email", e)
                .append("password_hash", enc.encode(String.valueOf(b.get("password"))))
                .append("phone", b.get("phone"))
                .append("role", "CUSTOMER")
                .append("email_verified", false)
                .append("account_locked", false)
                .append("created_at", Instant.now().toString())
                .append("updated_at", Instant.now().toString());
        mongo.save(user, "users");
        Map<String, Object> clean = sanitizeUser(user);
        String t = jwt.createToken(id, e, "CUSTOMER", String.valueOf(clean.get("name")));
        return ok(Map.of("token", t, "user", clean));
    }

    @PostMapping("/auth/login")
    Map<String, Object> login(@RequestBody Map<String, Object> b) {
        String e = String.valueOf(b.get("email")).trim().toLowerCase(Locale.ROOT);
        String p = String.valueOf(b.get("password"));
        if (e.equals(adminEmail.toLowerCase(Locale.ROOT)) && p.equals(adminPassword)) {
            Document existing = mongo.findOne(Query.query(Criteria.where("email").is(e)), Document.class, "users");
            if (existing == null) {
                long id = nextSeq("users");
                existing = new Document("_id", id)
                        .append("id", id)
                        .append("first_name", "MRT")
                        .append("last_name", "Admin")
                        .append("email", e)
                        .append("password_hash", enc.encode(p))
                        .append("role", "SUPER_ADMIN")
                        .append("email_verified", true)
                        .append("account_locked", false)
                        .append("created_at", Instant.now().toString())
                        .append("updated_at", Instant.now().toString());
                mongo.save(existing, "users");
            }
            Map<String, Object> clean = sanitizeUser(existing);
            long uid = ((Number) existing.get("id")).longValue();
            String role = existing.getString("role");
            String t = jwt.createToken(uid, e, role, String.valueOf(clean.get("name")));
            return ok(Map.of("token", t, "user", clean));
        }

        Document u = mongo.findOne(
                Query.query(Criteria.where("email").is(e).and("account_locked").ne(true)),
                Document.class,
                "users"
        );
        if (u == null || !enc.matches(p, String.valueOf(u.get("password_hash")))) {
            return fail("Invalid email or password");
        }
        long id = ((Number) u.get("id")).longValue();
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(id)),
                new Update().set("last_login_at", Instant.now().toString()),
                "users"
        );
        Map<String, Object> clean = sanitizeUser(u);
        String t = jwt.createToken(id, e, u.getString("role"), String.valueOf(clean.get("name")));
        return ok(Map.of("token", t, "user", clean));
    }

    @PostMapping("/auth/logout")
    Map<String, Object> logout() {
        return ok("Logged out");
    }

    @GetMapping("/auth/me")
    Map<String, Object> me(@RequestHeader(value = "Authorization", required = false) String h) {
        Long id = auth(h);
        if (id == null) return fail("Not authenticated");
        Document u = mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "users");
        return u == null ? fail("Not authenticated") : ok(sanitizeUser(u));
    }

    @PostMapping("/auth/forgot-password")
    Map<String, Object> forgotPassword(@RequestBody Map<String, Object> b) {
        String email = String.valueOf(b.getOrDefault("email", "")).trim().toLowerCase(Locale.ROOT);
        if (email.isBlank()) return fail("Email address is required");
        Document u = mongo.findOne(Query.query(Criteria.where("email").is(email)), Document.class, "users");
        if (u != null) {
            String token = UUID.randomUUID().toString();
            mongo.save(new Document("_id", token)
                    .append("token", token)
                    .append("user_id", u.get("id"))
                    .append("email", email)
                    .append("created_at", Instant.now().toString())
                    .append("used", false), "password_resets");
        }
        return ok(Map.of("sent", true, "message", "If an account exists for this email, password reset instructions have been generated."));
    }

    @PostMapping("/auth/reset-password")
    Map<String, Object> resetPassword(@RequestBody Map<String, Object> b) {
        String token = String.valueOf(b.getOrDefault("token", "")).trim();
        String password = String.valueOf(b.getOrDefault("password", ""));
        if (token.isBlank() || password.length() < 6) {
            return fail("Valid reset token and a password of at least 6 characters are required");
        }
        Document reset = mongo.findOne(Query.query(Criteria.where("token").is(token).and("used").ne(true)), Document.class, "password_resets");
        if (reset == null) return fail("Invalid or expired reset token");
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(reset.get("user_id"))),
                new Update().set("password_hash", enc.encode(password)).set("updated_at", Instant.now().toString()),
                "users"
        );
        mongo.updateFirst(Query.query(Criteria.where("token").is(token)), new Update().set("used", true), "password_resets");
        return ok(Map.of("reset", true));
    }

    // ─── Storefront ───────────────────────────────────────────────────────────

    @GetMapping("/products")
    Map<String, Object> products(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Long categoryId
    ) {
        Criteria c = Criteria.where("status").is("ACTIVE");
        if (search != null && !search.isBlank()) {
            c = c.and("name").regex(java.util.regex.Pattern.quote(search.trim()), "i");
        }
        if (categoryId != null) {
            c = c.and("category_id").is(categoryId);
        }
        Query q = Query.query(c).with(Sort.by(Sort.Order.desc("featured"), Sort.Order.desc("id")));
        return ok(enrichProducts(mongo.find(q, Document.class, "products")));
    }

    @GetMapping("/products/{id}")
    Map<String, Object> product(@PathVariable long id) {
        Document p = mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "products");
        return ok(enrichProduct(p));
    }

    @GetMapping("/products/{id}/images")
    Map<String, Object> images(@PathVariable long id) {
        Query q = Query.query(Criteria.where("product_id").is(id))
                .with(Sort.by(Sort.Order.asc("sort_order"), Sort.Order.asc("id")));
        return ok(toCleanList(mongo.find(q, Document.class, "product_images")));
    }

    @GetMapping("/products/featured")
    Map<String, Object> featured() {
        Query q = Query.query(Criteria.where("status").is("ACTIVE").and("featured").is(true))
                .with(Sort.by(Sort.Order.desc("id")));
        return ok(enrichProducts(mongo.find(q, Document.class, "products")));
    }

    @GetMapping("/products/offers")
    Map<String, Object> productOffers() {
        Query q = Query.query(Criteria.where("status").is("ACTIVE").and("original_price").ne(null))
                .with(Sort.by(Sort.Order.desc("id")));
        List<Document> filtered = mongo.find(q, Document.class, "products").stream()
                .filter(d -> toDouble(d.get("original_price")) > toDouble(d.get("price")))
                .toList();
        return ok(enrichProducts(filtered));
    }

    @GetMapping("/categories")
    Map<String, Object> cats() {
        Query q = Query.query(Criteria.where("active").is(true)).with(Sort.by(Sort.Order.asc("name")));
        List<Map<String, Object>> out = mongo.find(q, Document.class, "categories").stream().map(c -> {
            Map<String, Object> m = toCleanMap(c);
            long count = mongo.count(Query.query(Criteria.where("category_id").is(c.get("id")).and("status").is("ACTIVE")), "products");
            m.put("product_count", count);
            return m;
        }).toList();
        return ok(out);
    }

    @GetMapping("/categories/{id}")
    Map<String, Object> cat(@PathVariable long id) {
        return ok(toCleanMap(mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "categories")));
    }

    @GetMapping("/categories/{id}/image")
    Map<String, Object> categoryImage(@PathVariable long id) {
        Document c = mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "categories");
        if (c == null) return ok(Map.of("id", id));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", c.get("id"));
        out.put("image_url", c.get("image_url"));
        return ok(out);
    }

    // ─── Media Upload & Serving (GridFS) ──────────────────────────────────────

    @PostMapping(value = "/admin/uploads", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    ResponseEntity<Map<String, Object>> uploadImage(@RequestParam("file") MultipartFile file) throws IOException {
        if (file == null || file.isEmpty()) {
            return ResponseEntity.badRequest().body(fail("Image file is required"));
        }
        String contentType = file.getContentType() == null ? "" : file.getContentType().toLowerCase(Locale.ROOT);
        if (!ALLOWED_IMAGE_TYPES.contains(contentType)) {
            return ResponseEntity.badRequest().body(fail("Only PNG, JPG, and WebP images are supported"));
        }
        String filename = Optional.ofNullable(file.getOriginalFilename()).orElse("upload.png");
        Document metadata = new Document("contentType", contentType).append("uploadedAt", Instant.now().toString());
        ObjectId id = gridFs.store(file.getInputStream(), filename, contentType, metadata);
        String idHex = id.toHexString();
        return ResponseEntity.ok(ok(Map.of(
                "id", idHex,
                "url", "/api/media/" + idHex,
                "filename", filename,
                "contentType", contentType,
                "size", file.getSize()
        )));
    }

    @GetMapping("/media/{id}")
    ResponseEntity<InputStreamResource> serveMedia(@PathVariable String id) throws IOException {
        if (!ObjectId.isValid(id)) {
            return ResponseEntity.notFound().build();
        }
        GridFSFile file = gridFs.findOne(Query.query(Criteria.where("_id").is(new ObjectId(id))));
        if (file == null) {
            return ResponseEntity.notFound().build();
        }
        GridFsResource resource = gridFs.getResource(file);
        String contentType = file.getMetadata() != null && file.getMetadata().getString("_contentType") != null
                ? file.getMetadata().getString("_contentType")
                : (file.getMetadata() != null ? file.getMetadata().getString("contentType") : MediaType.APPLICATION_OCTET_STREAM_VALUE);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(contentType != null ? contentType : MediaType.APPLICATION_OCTET_STREAM_VALUE))
                .cacheControl(CacheControl.maxAge(1, TimeUnit.DAYS).cachePublic())
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + file.getFilename() + "\"")
                .body(new InputStreamResource(resource.getInputStream()));
    }

    @DeleteMapping("/admin/media/{id}")
    Map<String, Object> deleteMedia(@PathVariable String id) {
        if (ObjectId.isValid(id)) {
            gridFs.delete(Query.query(Criteria.where("_id").is(new ObjectId(id))));
        }
        return ok("Deleted");
    }

    // ─── Cart & Wishlist ──────────────────────────────────────────────────────

    @GetMapping("/cart")
    Map<String, Object> cart(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        List<Document> items = mongo.find(Query.query(Criteria.where("user_id").is(u)), Document.class, "cart_items");
        List<Map<String, Object>> enriched = items.stream().map(ci -> {
            Map<String, Object> m = toCleanMap(ci);
            Document p = mongo.findOne(Query.query(Criteria.where("id").is(ci.get("product_id"))), Document.class, "products");
            if (p != null) {
                Map<String, Object> enrichedProduct = enrichProduct(p);
                m.put("product", enrichedProduct);
                m.put("name", p.get("name"));
                m.put("price", p.get("price"));
                m.put("image_url", p.get("image_url"));
                m.put("stock", p.get("stock"));
                m.put("category", enrichedProduct.get("category"));
                m.put("material", p.get("material"));
                m.put("weight", p.get("weight"));
            }
            return m;
        }).toList();
        return ok(enriched);
    }

    @PostMapping("/cart/items")
    Map<String, Object> addCart(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        long p = toLong(b.get("productId"));
        int q = Integer.parseInt(String.valueOf(b.getOrDefault("quantity", 1)));
        Document existing = mongo.findOne(
                Query.query(Criteria.where("user_id").is(u).and("product_id").is(p)),
                Document.class,
                "cart_items"
        );
        if (existing == null) {
            long id = nextSeq("cart_items");
            mongo.save(new Document("_id", id).append("id", id).append("user_id", u).append("product_id", p).append("quantity", q), "cart_items");
        } else {
            mongo.updateFirst(Query.query(Criteria.where("id").is(existing.get("id"))), new Update().inc("quantity", q), "cart_items");
        }
        return cart(h);
    }

    @PutMapping("/cart/items/{id}")
    Map<String, Object> updateCart(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(id).and("user_id").is(u)),
                new Update().set("quantity", Integer.parseInt(String.valueOf(b.get("quantity")))),
                "cart_items"
        );
        return cart(h);
    }

    @DeleteMapping("/cart/items/{id}")
    Map<String, Object> delCart(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        mongo.remove(Query.query(Criteria.where("id").is(id).and("user_id").is(u)), "cart_items");
        return cart(h);
    }

    @DeleteMapping("/cart")
    Map<String, Object> clearCart(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        mongo.remove(Query.query(Criteria.where("user_id").is(u)), "cart_items");
        return cart(h);
    }

    @GetMapping("/wishlist")
    Map<String, Object> wishlist(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        List<Document> items = mongo.find(Query.query(Criteria.where("user_id").is(u)), Document.class, "wishlists");
        List<Map<String, Object>> enriched = items.stream().map(w -> {
            Map<String, Object> m = toCleanMap(w);
            Document p = mongo.findOne(Query.query(Criteria.where("id").is(w.get("product_id"))), Document.class, "products");
            if (p != null) {
                m.put("name", p.get("name"));
                m.put("price", p.get("price"));
                m.put("image_url", p.get("image_url"));
            }
            return m;
        }).toList();
        return ok(enriched);
    }

    @PostMapping("/wishlist/items/{id}")
    Map<String, Object> wish(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        if (!mongo.exists(Query.query(Criteria.where("user_id").is(u).and("product_id").is(id)), "wishlists")) {
            long wid = nextSeq("wishlists");
            mongo.save(new Document("_id", wid).append("id", wid).append("user_id", u).append("product_id", id), "wishlists");
        }
        return wishlist(h);
    }

    @DeleteMapping("/wishlist/items/{id}")
    Map<String, Object> unwish(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        mongo.remove(Query.query(Criteria.where("user_id").is(u).and("product_id").is(id)), "wishlists");
        return wishlist(h);
    }

    // ─── Orders, Custom Orders, Reviews, User ─────────────────────────────────

    @PostMapping("/custom-orders")
    Map<String, Object> custom(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) {
            u = resolveUserIdByEmail(b.get("email"));
        }
        long id = nextSeq("custom_orders");
        Object qtyVal = b.containsKey("quantity") ? b.get("quantity") : b.get("qty");
        Document doc = new Document("_id", id).append("id", id)
                .append("user_id", u)
                .append("name", b.get("name"))
                .append("email", b.get("email"))
                .append("phone", b.get("phone"))
                .append("product", b.get("product"))
                .append("quantity", qtyVal)
                .append("details", b.get("details"))
                .append("status", "New")
                .append("messages", List.of())
                .append("created_at", Instant.now().toString());
        mongo.save(doc, "custom_orders");
        createRichNotification(u, "ADMIN", "✉️", "New Custom / Bulk Order Request",
                "New custom order request #" + id + " from " + b.getOrDefault("name", "Customer") + " for " + b.getOrDefault("product", "custom brassware"),
                Map.of("custom_order_id", id));
        recordActivity(String.valueOf(b.getOrDefault("name", "Customer")), "Submitted custom order request #" + id, "add");
        return ok(toCleanMap(doc));
    }

    @GetMapping("/custom-orders")
    Map<String, Object> listCustomOrders(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        Query q = Query.query(Criteria.where("user_id").is(u)).with(Sort.by(Sort.Order.desc("created_at")));
        return ok(toCleanList(mongo.find(q, Document.class, "custom_orders")));
    }

    @GetMapping("/custom-orders/{id}")
    Map<String, Object> getCustomOrder(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        return ok(toCleanMap(mongo.findOne(Query.query(Criteria.where("id").is(id).and("user_id").is(u)), Document.class, "custom_orders")));
    }

    @PostMapping("/custom-orders/{id}/messages")
    Map<String, Object> addCustomOrderMessage(
            @RequestHeader(value = "Authorization", required = false) String h,
            @PathVariable long id,
            @RequestBody Map<String, Object> b
    ) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        Document msg = new Document("user_id", u)
                .append("message", b.get("message"))
                .append("created_at", Instant.now().toString());
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(id).and("user_id").is(u)),
                new Update().push("messages", msg),
                "custom_orders"
        );
        return getCustomOrder(h, id);
    }

    @PostMapping("/offers/validate")
    Map<String, Object> validateOffer(@RequestBody Map<String, Object> b) {
        String code = String.valueOf(b.getOrDefault("code", "")).trim();
        double subtotal = toDouble(b.get("subtotal"));
        if (code.isBlank()) return fail("Coupon code is required");
        Document offer = mongo.findOne(
                Query.query(Criteria.where("code").regex("^" + java.util.regex.Pattern.quote(code) + "$", "i").and("active").is(true)),
                Document.class,
                "offers"
        );
        if (offer == null) return fail("Invalid or expired coupon code");
        double minOrder = toDouble(offer.get("min_order"));
        if (minOrder > 0 && subtotal < minOrder) {
            return fail("Minimum order of ₹" + Math.round(minOrder) + " required for this coupon");
        }
        String dtype = String.valueOf(offer.getOrDefault("discount_type", "PERCENTAGE")).toUpperCase(Locale.ROOT);
        double dval = toDouble(offer.get("discount_value"));
        double discountAmount = dtype.contains("PERCENT") ? Math.round((subtotal * dval) / 100.0) : Math.min(subtotal, dval);
        return ok(Map.of(
                "valid", true,
                "code", offer.getString("code"),
                "title", offer.getOrDefault("title", offer.getString("code")),
                "discountType", dtype,
                "discountValue", dval,
                "discountAmount", discountAmount
        ));
    }

    @GetMapping("/orders")
    Map<String, Object> orders(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        Query q = Query.query(Criteria.where("user_id").is(u)).with(Sort.by(Sort.Order.desc("created_at")));
        return ok(toCleanList(mongo.find(q, Document.class, "orders")));
    }

    @GetMapping("/orders/{id}")
    Map<String, Object> order(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        return ok(toCleanMap(mongo.findOne(Query.query(Criteria.where("id").is(id).and("user_id").is(u)), Document.class, "orders")));
    }

    @PostMapping("/orders")
    Map<String, Object> createOrder(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        Document userDoc = mongo.findOne(Query.query(Criteria.where("id").is(u)), Document.class, "users");
        String customerName = userDoc != null ? String.valueOf(sanitizeUser(userDoc).get("name")) : "Customer";
        long id = nextSeq("orders");
        String no = "MRT-" + System.currentTimeMillis();
        Object itemsObj = b.getOrDefault("items", List.of());
        String shippingAddress = b.get("shippingAddress") != null ? String.valueOf(b.get("shippingAddress")) : "";
        String city = b.get("city") != null ? String.valueOf(b.get("city")) : "";
        Document doc = new Document("_id", id).append("id", id)
                .append("user_id", u)
                .append("customer", customerName)
                .append("city", city)
                .append("order_number", no)
                .append("status", "Processing")
                .append("payment_status", "Pending")
                .append("total", toDouble(b.getOrDefault("total", 0)))
                .append("coupon_code", b.get("couponCode"))
                .append("discount", toDouble(b.get("discount")))
                .append("shipping_address", shippingAddress)
                .append("items", itemsObj)
                .append("created_at", Instant.now().toString());
        mongo.save(doc, "orders");
        if (itemsObj instanceof List<?> list) {
            for (Object entry : list) {
                if (entry instanceof Map<?, ?> itemMap && itemMap.get("productId") != null) {
                    long pid = toLong(itemMap.get("productId"));
                    int qty = Integer.parseInt(String.valueOf(itemMap.get("quantity") != null ? itemMap.get("quantity") : 1));
                    Document prod = mongo.findOne(Query.query(Criteria.where("id").is(pid)), Document.class, "products");
                    if (prod != null) {
                        int cur = prod.get("stock") instanceof Number n ? n.intValue() : 0;
                        mongo.updateFirst(Query.query(Criteria.where("id").is(pid)), new Update().set("stock", Math.max(0, cur - qty)), "products");
                    }
                }
            }
        }
        if (b.get("couponCode") != null && !String.valueOf(b.get("couponCode")).isBlank()) {
            mongo.updateFirst(
                    Query.query(Criteria.where("code").regex("^" + java.util.regex.Pattern.quote(String.valueOf(b.get("couponCode")).trim()) + "$", "i")),
                    new Update().inc("used", 1),
                    "offers"
            );
        }
        createNotification(u, "📦", "New order " + no + " placed by " + customerName + " (₹" + Math.round(toDouble(b.getOrDefault("total", 0))) + ")");
        recordActivity(customerName, "Placed order " + no, "add");
        return ok(toCleanMap(doc));
    }

    @PostMapping("/orders/{id}/cancel")
    Map<String, Object> cancelOrder(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        mongo.updateFirst(Query.query(Criteria.where("id").is(id).and("user_id").is(u)), new Update().set("status", "Cancelled"), "orders");
        return order(h, id);
    }

    @GetMapping("/orders/{id}/tracking")
    Map<String, Object> tracking(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        Document o = mongo.findOne(Query.query(Criteria.where("id").is(id).and("user_id").is(u)), Document.class, "orders");
        if (o == null) return ok(null);
        return ok(Map.of(
                "id", o.get("id"),
                "order_number", o.get("order_number"),
                "status", o.get("status"),
                "payment_status", o.get("payment_status"),
                "created_at", o.get("created_at")
        ));
    }

    @PostMapping("/payments/create")
    Map<String, Object> paymentCreate(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        if (auth(h) == null) return fail("Authentication required");
        return ok(Map.of("paymentId", "PAY-" + System.currentTimeMillis(), "status", "CREATED", "amount", b.get("amount")));
    }

    @PostMapping("/payments/verify")
    Map<String, Object> paymentVerify(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        if (auth(h) == null) return fail("Authentication required");
        if (b.get("orderId") != null) {
            long orderId = toLong(b.get("orderId"));
            mongo.updateFirst(
                    Query.query(Criteria.where("id").is(orderId)),
                    new Update().set("payment_status", "Paid").set("payment_id", b.get("paymentId")),
                    "orders"
            );
        }
        return ok(Map.of("verified", true));
    }

    @GetMapping("/payments/{orderId}")
    Map<String, Object> payment(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long orderId) {
        if (auth(h) == null) return fail("Authentication required");
        Document o = mongo.findOne(Query.query(Criteria.where("id").is(orderId)), Document.class, "orders");
        return ok(toCleanMap(o));
    }

    @GetMapping("/reviews/product/{id}")
    Map<String, Object> reviews(@PathVariable long id) {
        List<Document> revs = mongo.find(Query.query(Criteria.where("product_id").is(id).and("status").is("APPROVED")), Document.class, "reviews");
        List<Map<String, Object>> out = revs.stream().map(r -> {
            Map<String, Object> m = toCleanMap(r);
            Document u = mongo.findOne(Query.query(Criteria.where("id").is(r.get("user_id"))), Document.class, "users");
            if (u != null) m.put("name", sanitizeUser(u).get("name"));
            return m;
        }).toList();
        return ok(out);
    }

    @PostMapping("/reviews")
    Map<String, Object> review(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        long id = nextSeq("reviews");
        long productId = toLong(b.get("productId"));
        Object body = b.containsKey("body") ? b.get("body") : b.get("comment");
        Document doc = new Document("_id", id).append("id", id)
                .append("user_id", u)
                .append("product_id", productId)
                .append("rating", b.getOrDefault("rating", 5))
                .append("title", b.get("title"))
                .append("body", body)
                .append("status", "APPROVED")
                .append("created_at", Instant.now().toString());
        mongo.save(doc, "reviews");
        recomputeProductRating(productId);
        return ok(toCleanMap(doc));
    }

    @GetMapping("/user/profile")
    Map<String, Object> profile(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        return ok(sanitizeUser(mongo.findOne(Query.query(Criteria.where("id").is(u)), Document.class, "users")));
    }

    @PutMapping("/user/profile")
    Map<String, Object> profileUpdate(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        String[] parts = splitName(b.get("name"), null);
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(u)),
                new Update().set("first_name", parts[0]).set("last_name", parts[1])
                        .set("phone", b.get("phone")).set("updated_at", Instant.now().toString()),
                "users"
        );
        return profile(h);
    }

    @PutMapping("/user/password")
    Map<String, Object> userPasswordUpdate(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        Document user = mongo.findOne(Query.query(Criteria.where("id").is(u)), Document.class, "users");
        if (user == null) return fail("User not found");
        String current = b.get("currentPassword") != null ? String.valueOf(b.get("currentPassword")) : "";
        String next = String.valueOf(b.getOrDefault("newPassword", ""));
        if (next.length() < 6) return fail("New password must be at least 6 characters");
        if (!current.isEmpty() && !enc.matches(current, String.valueOf(user.get("password_hash")))) {
            return fail("Current password is incorrect");
        }
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(u)),
                new Update().set("password_hash", enc.encode(next)).set("updated_at", Instant.now().toString()),
                "users"
        );
        return ok("Password updated");
    }

    @GetMapping("/user/addresses")
    Map<String, Object> listAddresses(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        Query q = Query.query(Criteria.where("user_id").is(u)).with(Sort.by(Sort.Order.desc("is_default"), Sort.Order.desc("id")));
        return ok(toCleanList(mongo.find(q, Document.class, "user_addresses")));
    }

    @GetMapping("/user/addresses/{id}")
    Map<String, Object> getAddress(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        return ok(toCleanMap(mongo.findOne(Query.query(Criteria.where("id").is(id).and("user_id").is(u)), Document.class, "user_addresses")));
    }

    @PostMapping("/user/addresses")
    Map<String, Object> createAddress(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        long id = nextSeq("user_addresses");
        boolean isDefault = Boolean.parseBoolean(String.valueOf(b.getOrDefault("isDefault", false)));
        if (isDefault) {
            mongo.updateMulti(Query.query(Criteria.where("user_id").is(u)), new Update().set("is_default", false), "user_addresses");
        }
        Document doc = new Document("_id", id).append("id", id)
                .append("user_id", u)
                .append("label", b.getOrDefault("label", "Home"))
                .append("full_name", b.get("fullName"))
                .append("phone", b.get("phone"))
                .append("line1", b.get("line1"))
                .append("line2", b.get("line2"))
                .append("city", b.get("city"))
                .append("state", b.get("state"))
                .append("postal_code", b.get("postalCode"))
                .append("is_default", isDefault)
                .append("created_at", Instant.now().toString());
        mongo.save(doc, "user_addresses");
        return listAddresses(h);
    }

    @PutMapping("/user/addresses/{id}")
    Map<String, Object> updateAddress(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        boolean isDefault = Boolean.parseBoolean(String.valueOf(b.getOrDefault("isDefault", false)));
        if (isDefault) {
            mongo.updateMulti(Query.query(Criteria.where("user_id").is(u)), new Update().set("is_default", false), "user_addresses");
        }
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(id).and("user_id").is(u)),
                new Update()
                        .set("label", b.getOrDefault("label", "Home"))
                        .set("full_name", b.get("fullName"))
                        .set("phone", b.get("phone"))
                        .set("line1", b.get("line1"))
                        .set("line2", b.get("line2"))
                        .set("city", b.get("city"))
                        .set("state", b.get("state"))
                        .set("postal_code", b.get("postalCode"))
                        .set("is_default", isDefault),
                "user_addresses"
        );
        return listAddresses(h);
    }

    @DeleteMapping("/user/addresses/{id}")
    Map<String, Object> deleteAddress(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        mongo.remove(Query.query(Criteria.where("id").is(id).and("user_id").is(u)), "user_addresses");
        return listAddresses(h);
    }

    @GetMapping("/notifications")
    Map<String, Object> userNotifications(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        Document userDoc = mongo.findOne(Query.query(Criteria.where("id").is(u)), Document.class, "users");
        String userEmail = userDoc != null ? userDoc.getString("email") : null;
        Criteria owner = userEmail != null
                ? new Criteria().orOperator(
                        Criteria.where("user_id").is(u),
                        Criteria.where("customer_email").regex("^" + java.util.regex.Pattern.quote(userEmail) + "$", "i")
                  )
                : Criteria.where("user_id").is(u);
        Criteria c = new Criteria().andOperator(owner, Criteria.where("audience").ne("ADMIN"));
        Query q = Query.query(c).with(Sort.by(Sort.Order.desc("created_at")));
        List<Map<String, Object>> out = mongo.find(q, Document.class, "notifications").stream().map(n -> {
            Map<String, Object> m = toCleanMap(n);
            boolean read = Boolean.TRUE.equals(n.getBoolean("read_flag")) || Boolean.TRUE.equals(n.getBoolean("read"));
            m.put("read", read);
            m.put("msg", n.getOrDefault("msg", n.getOrDefault("message", "")));
            m.put("time", n.getOrDefault("time", n.getOrDefault("created_at", "")));
            if (n.get("quotation_id") instanceof Number qid) {
                Document quoteDoc = mongo.findOne(Query.query(Criteria.where("id").is(qid.longValue())), Document.class, "quotations");
                if (quoteDoc != null) {
                    m.put("quotation", enrichQuotation(quoteDoc));
                }
            }
            return m;
        }).toList();
        return ok(out);
    }

    @PatchMapping("/notifications/{id}/read")
    Map<String, Object> userNotificationRead(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        mongo.updateFirst(Query.query(Criteria.where("id").is(id)), new Update().set("read_flag", true).set("read", true), "notifications");
        return ok("Read");
    }

    @PatchMapping("/notifications/read-all")
    Map<String, Object> userNotificationsReadAll(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        mongo.updateMulti(
                Query.query(Criteria.where("user_id").is(u).and("audience").ne("ADMIN")),
                new Update().set("read_flag", true).set("read", true),
                "notifications"
        );
        return ok("All read");
    }

    @GetMapping("/quotations")
    Map<String, Object> userQuotes(@RequestHeader(value = "Authorization", required = false) String h) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        Document userDoc = mongo.findOne(Query.query(Criteria.where("id").is(u)), Document.class, "users");
        String userEmail = userDoc != null ? userDoc.getString("email") : null;
        Query q = new Query().with(Sort.by(Sort.Order.desc("created_at")));
        List<Map<String, Object>> out = mongo.find(q, Document.class, "quotations").stream()
                .filter(doc -> ownsQuotation(doc, u, userEmail))
                .map(this::enrichQuotation)
                .toList();
        return ok(out);
    }

    @GetMapping("/quotations/{id}")
    Map<String, Object> userQuote(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        Document userDoc = mongo.findOne(Query.query(Criteria.where("id").is(u)), Document.class, "users");
        String userEmail = userDoc != null ? userDoc.getString("email") : null;
        Document q = mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "quotations");
        if (!ownsQuotation(q, u, userEmail)) return fail("Quotation not found");
        return ok(enrichQuotation(q));
    }

    @PostMapping("/quotations/{id}/accept")
    Map<String, Object> acceptQuote(@RequestHeader(value = "Authorization", required = false) String h, @PathVariable long id) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        Document userDoc = mongo.findOne(Query.query(Criteria.where("id").is(u)), Document.class, "users");
        String userEmail = userDoc != null ? userDoc.getString("email") : null;
        String customerName = userDoc != null ? String.valueOf(sanitizeUser(userDoc).get("name")) : "Customer";
        Document q = mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "quotations");
        if (!ownsQuotation(q, u, userEmail)) return fail("Quotation not found");

        String now = Instant.now().toString();
        Document histEntry = new Document("actor", "CUSTOMER").append("action", "ACCEPTED").append("at", now);
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(id)),
                new Update().set("status", "Accepted").set("responded_at", now).set("updated_at", now).push("history", histEntry),
                "quotations"
        );
        if (q.get("custom_order_id") instanceof Number coId) {
            mongo.updateFirst(
                    Query.query(Criteria.where("id").is(coId.longValue())),
                    new Update().set("status", "Confirmed").set("updated_at", now),
                    "custom_orders"
            );
        }
        mongo.updateMulti(
                Query.query(Criteria.where("quotation_id").is(id).and("audience").is("CUSTOMER")),
                new Update().set("read_flag", true).set("read", true),
                "notifications"
        );
        String prodName = String.valueOf(q.getOrDefault("product", "Custom Order"));
        createRichNotification(u, "ADMIN", "✅", "Quotation Accepted",
                customerName + " accepted quotation #" + id + " (₹" + Math.round(toDouble(q.get("amount"))) + ") for " + prodName + ".",
                Map.of("quotation_id", id, "custom_order_id", q.get("custom_order_id")));
        recordActivity(customerName, "Accepted quotation #" + id + " for " + prodName, "add");
        return ok(enrichQuotation(mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "quotations")));
    }

    @PostMapping("/quotations/{id}/renegotiate")
    Map<String, Object> renegotiateQuote(
            @RequestHeader(value = "Authorization", required = false) String h,
            @PathVariable long id,
            @RequestBody Map<String, Object> b
    ) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        Document userDoc = mongo.findOne(Query.query(Criteria.where("id").is(u)), Document.class, "users");
        String userEmail = userDoc != null ? userDoc.getString("email") : null;
        String customerName = userDoc != null ? String.valueOf(sanitizeUser(userDoc).get("name")) : "Customer";
        Document q = mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "quotations");
        if (!ownsQuotation(q, u, userEmail)) return fail("Quotation not found");

        String message = b.get("message") != null ? String.valueOf(b.get("message")).trim() : "";
        Double proposedAmount = (b.get("proposedAmount") != null && !String.valueOf(b.get("proposedAmount")).isBlank())
                ? toDouble(b.get("proposedAmount")) : null;
        if (message.isEmpty() && proposedAmount == null) {
            return fail("Please enter a counter-offer amount or renegotiation message");
        }

        String now = Instant.now().toString();
        Document histEntry = new Document("actor", "CUSTOMER")
                .append("action", "RENEGOTIATE")
                .append("proposed_amount", proposedAmount)
                .append("message", message)
                .append("at", now);
        Update qu = new Update()
                .set("status", "Renegotiation Requested")
                .set("customer_feedback", message)
                .set("responded_at", now)
                .set("updated_at", now)
                .push("history", histEntry);
        if (proposedAmount != null) qu.set("customer_counter_amount", proposedAmount);
        mongo.updateFirst(Query.query(Criteria.where("id").is(id)), qu, "quotations");

        if (q.get("custom_order_id") instanceof Number coId) {
            Document msgDoc = new Document("actor", "CUSTOMER")
                    .append("user_id", u)
                    .append("type", "RENEGOTIATION")
                    .append("proposed_amount", proposedAmount)
                    .append("message", message)
                    .append("created_at", now);
            Update cou = new Update()
                    .set("status", "Renegotiating")
                    .set("renegotiation_note", message)
                    .set("updated_at", now)
                    .push("messages", msgDoc);
            if (proposedAmount != null) cou.set("budget", proposedAmount);
            mongo.updateFirst(Query.query(Criteria.where("id").is(coId.longValue())), cou, "custom_orders");
        }
        mongo.updateMulti(
                Query.query(Criteria.where("quotation_id").is(id).and("audience").is("CUSTOMER")),
                new Update().set("read_flag", true).set("read", true),
                "notifications"
        );
        String prodName = String.valueOf(q.getOrDefault("product", "Custom Order"));
        String summary = customerName + " requested renegotiation on quotation #" + id + " for " + prodName
                + (proposedAmount != null ? " (Proposed: ₹" + Math.round(proposedAmount) + ")" : "")
                + (!message.isEmpty() ? " — \"" + message + "\"" : "");
        createRichNotification(u, "ADMIN", "💬", "Quotation Renegotiation Requested", summary,
                Map.of("quotation_id", id, "custom_order_id", q.get("custom_order_id")));
        recordActivity(customerName, "Requested renegotiation on quotation #" + id, "update");
        return ok(enrichQuotation(mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "quotations")));
    }

    @PostMapping("/quotations/{id}/reject")
    Map<String, Object> rejectQuote(
            @RequestHeader(value = "Authorization", required = false) String h,
            @PathVariable long id,
            @RequestBody(required = false) Map<String, Object> b
    ) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        Document userDoc = mongo.findOne(Query.query(Criteria.where("id").is(u)), Document.class, "users");
        String userEmail = userDoc != null ? userDoc.getString("email") : null;
        String customerName = userDoc != null ? String.valueOf(sanitizeUser(userDoc).get("name")) : "Customer";
        Document q = mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "quotations");
        if (!ownsQuotation(q, u, userEmail)) return fail("Quotation not found");

        String reason = (b != null && b.get("reason") != null) ? String.valueOf(b.get("reason")).trim() : "";
        String now = Instant.now().toString();
        Document histEntry = new Document("actor", "CUSTOMER")
                .append("action", "REJECTED")
                .append("message", reason)
                .append("at", now);
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(id)),
                new Update().set("status", "Rejected").set("rejection_reason", reason)
                        .set("responded_at", now).set("updated_at", now).push("history", histEntry),
                "quotations"
        );
        if (q.get("custom_order_id") instanceof Number coId) {
            mongo.updateFirst(
                    Query.query(Criteria.where("id").is(coId.longValue())),
                    new Update().set("status", "Declined").set("updated_at", now),
                    "custom_orders"
            );
        }
        mongo.updateMulti(
                Query.query(Criteria.where("quotation_id").is(id).and("audience").is("CUSTOMER")),
                new Update().set("read_flag", true).set("read", true),
                "notifications"
        );
        String prodName = String.valueOf(q.getOrDefault("product", "Custom Order"));
        createRichNotification(u, "ADMIN", "❌", "Quotation Rejected",
                customerName + " rejected quotation #" + id + " for " + prodName + (!reason.isEmpty() ? " — \"" + reason + "\"" : "."),
                Map.of("quotation_id", id, "custom_order_id", q.get("custom_order_id")));
        recordActivity(customerName, "Rejected quotation #" + id + " for " + prodName, "delete");
        return ok(enrichQuotation(mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "quotations")));
    }

    // ─── Admin Console ────────────────────────────────────────────────────────

    @GetMapping("/admin/dashboard")
    Map<String, Object> dashboard() {
        double rev = mongo.findAll(Document.class, "orders").stream()
                .mapToDouble(o -> toDouble(o.get("total"))).sum();
        return ok(Map.of(
                "products", mongo.count(new Query(), "products"),
                "orders", mongo.count(new Query(), "orders"),
                "customers", mongo.count(new Query(), "users"),
                "revenue", rev
        ));
    }

    @GetMapping("/admin/products")
    Map<String, Object> adminProducts() {
        Query q = new Query().with(Sort.by(Sort.Order.desc("id")));
        return ok(enrichProducts(mongo.find(q, Document.class, "products")));
    }

    @GetMapping("/admin/products/{id}")
    Map<String, Object> adminProduct(@PathVariable long id) {
        return product(id);
    }

    private Long resolveCategoryId(Object category) {
        if (category instanceof Number n) return n.longValue();
        if (category != null && !String.valueOf(category).isBlank()) {
            Document match = mongo.findOne(
                    Query.query(Criteria.where("name").regex("^" + java.util.regex.Pattern.quote(String.valueOf(category).trim()) + "$", "i")),
                    Document.class,
                    "categories"
            );
            if (match != null && match.get("id") instanceof Number n) return n.longValue();
        }
        return null;
    }

    @PostMapping("/admin/products")
    Map<String, Object> createProduct(@RequestBody Map<String, Object> b) {
        long id = nextSeq("products");
        Long categoryId = resolveCategoryId(b.get("category"));
        Document doc = new Document("_id", id).append("id", id)
                .append("name", b.get("name"))
                .append("category_id", categoryId)
                .append("category_name", b.get("category") instanceof String s ? s : null)
                .append("sku", b.get("sku"))
                .append("price", toDouble(b.get("price")))
                .append("original_price", b.get("originalPrice") != null && !String.valueOf(b.get("originalPrice")).isBlank() ? toDouble(b.get("originalPrice")) : null)
                .append("image_url", b.getOrDefault("image", b.get("imageUrl")))
                .append("material", b.get("material"))
                .append("weight", b.get("weight"))
                .append("dimensions", b.get("dimensions"))
                .append("description", b.get("description"))
                .append("stock", Integer.parseInt(String.valueOf(b.getOrDefault("stock", 0))))
                .append("status", String.valueOf(b.getOrDefault("status", "Active")).toUpperCase(Locale.ROOT))
                .append("featured", Boolean.parseBoolean(String.valueOf(b.getOrDefault("featured", false))))
                .append("antique", Boolean.parseBoolean(String.valueOf(b.getOrDefault("antique", false))))
                .append("customizable", Boolean.parseBoolean(String.valueOf(b.getOrDefault("customizable", false))))
                .append("badge", b.get("badge"))
                .append("occasion", b.get("occasion"))
                .append("hsn_code", b.getOrDefault("hsnCode", b.get("hsn_code")))
                .append("product_type", b.getOrDefault("productType", b.get("product_type")))
                .append("distributor", b.get("distributor"))
                .append("classification_confidence", b.getOrDefault("classificationConfidence", b.get("classification_confidence")))
                .append("rating", 0.0)
                .append("review_count", 0)
                .append("created_at", Instant.now().toString())
                .append("updated_at", Instant.now().toString());
        mongo.save(doc, "products");
        recordActivity("Admin", "Created product: " + b.get("name"), "add");
        return adminProducts();
    }

    @PutMapping("/admin/products/{id}")
    Map<String, Object> editProduct(@PathVariable long id, @RequestBody Map<String, Object> b) {
        Long categoryId = resolveCategoryId(b.get("category"));
        Update u = new Update()
                .set("name", b.get("name"))
                .set("category_id", categoryId)
                .set("category_name", b.get("category") instanceof String s ? s : null)
                .set("sku", b.get("sku"))
                .set("price", toDouble(b.get("price")))
                .set("original_price", b.get("originalPrice") != null && !String.valueOf(b.get("originalPrice")).isBlank() ? toDouble(b.get("originalPrice")) : null)
                .set("image_url", b.getOrDefault("image", b.get("imageUrl")))
                .set("material", b.get("material"))
                .set("weight", b.get("weight"))
                .set("dimensions", b.get("dimensions"))
                .set("stock", Integer.parseInt(String.valueOf(b.getOrDefault("stock", 0))))
                .set("description", b.get("description"))
                .set("status", String.valueOf(b.getOrDefault("status", "ACTIVE")).toUpperCase(Locale.ROOT))
                .set("updated_at", Instant.now().toString());
        if (b.containsKey("featured")) {
            u.set("featured", Boolean.parseBoolean(String.valueOf(b.get("featured"))));
        }
        if (b.containsKey("antique")) {
            u.set("antique", Boolean.parseBoolean(String.valueOf(b.get("antique"))));
        }
        if (b.containsKey("customizable")) {
            u.set("customizable", Boolean.parseBoolean(String.valueOf(b.get("customizable"))));
        }
        if (b.containsKey("badge")) {
            Object badge = b.get("badge");
            u.set("badge", badge == null || String.valueOf(badge).isBlank() ? null : String.valueOf(badge));
        }
        if (b.containsKey("occasion")) {
            u.set("occasion", b.get("occasion"));
        }
        if (b.containsKey("hsnCode") || b.containsKey("hsn_code")) {
            u.set("hsn_code", b.getOrDefault("hsnCode", b.get("hsn_code")));
        }
        if (b.containsKey("productType") || b.containsKey("product_type")) {
            u.set("product_type", b.getOrDefault("productType", b.get("product_type")));
        }
        if (b.containsKey("distributor")) {
            u.set("distributor", b.get("distributor"));
        }
        if (b.containsKey("classificationConfidence") || b.containsKey("classification_confidence")) {
            u.set("classification_confidence", b.getOrDefault("classificationConfidence", b.get("classification_confidence")));
        }
        mongo.updateFirst(Query.query(Criteria.where("id").is(id)), u, "products");
        recordActivity("Admin", "Updated product #" + id + " (" + b.get("name") + ")", "update");
        return product(id);
    }

    @DeleteMapping("/admin/products/{id}")
    Map<String, Object> removeProduct(@PathVariable long id) {
        mongo.remove(Query.query(Criteria.where("product_id").is(id)), "product_images");
        mongo.remove(Query.query(Criteria.where("id").is(id)), "products");
        recordActivity("Admin", "Deleted product #" + id, "delete");
        return ok("Deleted");
    }

    @PatchMapping("/admin/products/{id}/status")
    Map<String, Object> status(@PathVariable long id, @RequestBody Map<String, Object> b) {
        mongo.updateFirst(Query.query(Criteria.where("id").is(id)), new Update().set("status", b.get("status")), "products");
        return product(id);
    }

    @PostMapping("/admin/products/{id}/images")
    Map<String, Object> addImage(@PathVariable long id, @RequestBody Map<String, Object> b) {
        long imgId = nextSeq("product_images");
        Document doc = new Document("_id", imgId).append("id", imgId)
                .append("product_id", id)
                .append("image_url", b.get("imageUrl"))
                .append("sort_order", Integer.parseInt(String.valueOf(b.getOrDefault("sortOrder", 0))));
        mongo.save(doc, "product_images");
        return images(id);
    }

    @DeleteMapping("/admin/products/{id}/images/{imageId}")
    Map<String, Object> removeImage(@PathVariable long id, @PathVariable long imageId) {
        mongo.remove(Query.query(Criteria.where("id").is(imageId).and("product_id").is(id)), "product_images");
        return images(id);
    }

    @GetMapping("/admin/categories")
    Map<String, Object> adminCats() {
        List<Document> cats = mongo.find(new Query().with(Sort.by(Sort.Order.asc("name"))), Document.class, "categories");
        List<Map<String, Object>> out = cats.stream().map(c -> {
            Map<String, Object> m = toCleanMap(c);
            long count = mongo.count(Query.query(Criteria.where("category_id").is(c.get("id"))), "products");
            m.put("product_count", count);
            return m;
        }).toList();
        return ok(out);
    }

    @PostMapping("/admin/categories")
    Map<String, Object> addCat(@RequestBody Map<String, Object> b) {
        long id = nextSeq("categories");
        Document doc = new Document("_id", id).append("id", id)
                .append("name", b.get("name"))
                .append("image_url", b.get("imageUrl"))
                .append("description", b.get("description"))
                .append("active", true)
                .append("status", "ACTIVE");
        mongo.save(doc, "categories");
        return adminCats();
    }

    @PutMapping("/admin/categories/{id}")
    Map<String, Object> editCat(@PathVariable long id, @RequestBody Map<String, Object> b) {
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(id)),
                new Update().set("name", b.get("name"))
                        .set("image_url", b.get("imageUrl"))
                        .set("description", b.get("description"))
                        .set("active", b.getOrDefault("active", true)),
                "categories"
        );
        return adminCats();
    }

    @DeleteMapping("/admin/categories/{id}")
    Map<String, Object> removeCat(@PathVariable long id) {
        mongo.remove(Query.query(Criteria.where("id").is(id)), "categories");
        recordActivity("Admin", "Deleted category #" + id, "delete");
        return ok("Deleted");
    }

    @PostMapping("/admin/categories/{id}/image")
    Map<String, Object> addCategoryImage(@PathVariable long id, @RequestBody Map<String, Object> b) {
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(id)),
                new Update().set("image_url", b.get("imageUrl")),
                "categories"
        );
        return cat(id);
    }

    @DeleteMapping("/admin/categories/{id}/image")
    Map<String, Object> deleteCategoryImage(@PathVariable long id) {
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(id)),
                new Update().set("image_url", null),
                "categories"
        );
        return cat(id);
    }

    @GetMapping("/admin/categories/template")
    ResponseEntity<byte[]> categoryExcelTemplate() throws IOException {
        try (Workbook wb = new XSSFWorkbook(); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            Sheet sheet = wb.createSheet("Categories");
            Row header = sheet.createRow(0);
            header.createCell(0).setCellValue("Name");
            header.createCell(1).setCellValue("Description");
            header.createCell(2).setCellValue("Image URL");
            header.createCell(3).setCellValue("Active");

            Row sample = sheet.createRow(1);
            sample.createCell(0).setCellValue("Brass Temple Lamps");
            sample.createCell(1).setCellValue("Traditional Kerala nilavilakku and hanging diyas");
            sample.createCell(2).setCellValue("");
            sample.createCell(3).setCellValue("TRUE");

            for (int c = 0; c < 4; c++) sheet.autoSizeColumn(c);
            wb.write(bos);
            return ResponseEntity.ok()
                    .contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"categories_template.xlsx\"")
                    .body(bos.toByteArray());
        }
    }

    @PostMapping(value = "/admin/categories/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    ResponseEntity<Map<String, Object>> importCategoriesExcel(@RequestParam("file") MultipartFile file) {
        if (file == null || file.isEmpty()) {
            return ResponseEntity.badRequest().body(fail("Excel or CSV file is required"));
        }
        String fname = Optional.ofNullable(file.getOriginalFilename()).orElse("").toLowerCase(Locale.ROOT);
        List<List<String>> rows = new ArrayList<>();
        try {
            if (fname.endsWith(".csv")) {
                try (BufferedReader br = new BufferedReader(new InputStreamReader(file.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = br.readLine()) != null) {
                        if (!line.isBlank()) rows.add(parseCsvLine(line));
                    }
                }
            } else {
                try (Workbook wb = WorkbookFactory.create(file.getInputStream())) {
                    Sheet sheet = wb.getNumberOfSheets() > 0 ? wb.getSheetAt(0) : null;
                    if (sheet != null) {
                        DataFormatter fmt = new DataFormatter();
                        for (Row r : sheet) {
                            int last = Math.max(r.getLastCellNum(), (short) 0);
                            List<String> cells = new ArrayList<>(last);
                            boolean nonEmpty = false;
                            for (int c = 0; c < last; c++) {
                                Cell cell = r.getCell(c, Row.MissingCellPolicy.RETURN_BLANK_AS_NULL);
                                String val = cell == null ? "" : fmt.formatCellValue(cell).trim();
                                if (!val.isEmpty()) nonEmpty = true;
                                cells.add(val);
                            }
                            if (nonEmpty) rows.add(cells);
                        }
                    }
                }
            }
        } catch (Exception ex) {
            return ResponseEntity.badRequest().body(fail("Could not parse spreadsheet: " + ex.getMessage()));
        }

        if (rows.isEmpty()) {
            return ResponseEntity.badRequest().body(fail("Spreadsheet is empty"));
        }

        int nameIdx = -1, descIdx = -1, imgIdx = -1, activeIdx = -1;
        List<String> first = rows.get(0);
        for (int i = 0; i < first.size(); i++) {
            String h = first.get(i).trim().toLowerCase(Locale.ROOT).replaceAll("[_\\-]+", " ");
            if (nameIdx < 0 && Set.of("name", "category", "category name", "major category", "categories").contains(h)) nameIdx = i;
            else if (descIdx < 0 && Set.of("description", "desc", "details").contains(h)) descIdx = i;
            else if (imgIdx < 0 && Set.of("image url", "imageurl", "image", "img").contains(h)) imgIdx = i;
            else if (activeIdx < 0 && Set.of("active", "status", "enabled").contains(h)) activeIdx = i;
        }

        int startRow = 1;
        if (nameIdx < 0) {
            nameIdx = 0;
            descIdx = first.size() > 1 ? 1 : -1;
            imgIdx = first.size() > 2 ? 2 : -1;
            activeIdx = first.size() > 3 ? 3 : -1;
            startRow = 0;
        }

        Map<String, String[]> deduped = new LinkedHashMap<>();
        for (int r = startRow; r < rows.size(); r++) {
            List<String> row = rows.get(r);
            String rawName = nameIdx < row.size() ? row.get(nameIdx).trim() : "";
            if (rawName.isEmpty()) continue;
            String desc = descIdx >= 0 && descIdx < row.size() ? row.get(descIdx).trim() : "";
            String img = imgIdx >= 0 && imgIdx < row.size() ? row.get(imgIdx).trim() : "";
            String act = activeIdx >= 0 && activeIdx < row.size() ? row.get(activeIdx).trim() : "";
            String key = rawName.toLowerCase(Locale.ROOT);
            String[] prev = deduped.get(key);
            if (prev == null) {
                deduped.put(key, new String[]{rawName, desc, img, act});
            } else {
                if (prev[1].isEmpty() && !desc.isEmpty()) prev[1] = desc;
                if (prev[2].isEmpty() && !img.isEmpty()) prev[2] = img;
                if (prev[3].isEmpty() && !act.isEmpty()) prev[3] = act;
            }
        }

        if (deduped.isEmpty()) {
            return ResponseEntity.badRequest().body(fail("No valid category rows found in spreadsheet"));
        }

        int imported = 0;
        int updated = 0;
        for (String[] entry : deduped.values()) {
            String name = entry[0];
            String desc = entry[1];
            String img = entry[2];
            String actStr = entry[3].toLowerCase(Locale.ROOT);
            boolean active = actStr.isEmpty() || !Set.of("false", "0", "no", "inactive").contains(actStr);

            Document existing = mongo.findOne(
                    Query.query(Criteria.where("name").regex("^" + java.util.regex.Pattern.quote(name) + "$", "i")),
                    Document.class,
                    "categories"
            );
            if (existing == null) {
                long id = nextSeq("categories");
                Document doc = new Document("_id", id).append("id", id)
                        .append("name", name)
                        .append("description", desc.isEmpty() ? null : desc)
                        .append("image_url", img.isEmpty() ? null : img)
                        .append("active", active)
                        .append("status", active ? "ACTIVE" : "INACTIVE");
                mongo.save(doc, "categories");
                imported++;
            } else {
                Update u = new Update().set("name", name).set("active", active).set("status", active ? "ACTIVE" : "INACTIVE");
                if (!desc.isEmpty()) u.set("description", desc);
                if (!img.isEmpty()) u.set("image_url", img);
                mongo.updateFirst(Query.query(Criteria.where("id").is(existing.get("id"))), u, "categories");
                updated++;
            }
        }

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> refreshed = (List<Map<String, Object>>) adminCats().get("data");
        return ResponseEntity.ok(ok(Map.of(
                "imported", imported,
                "updated", updated,
                "total", deduped.size(),
                "categories", refreshed
        )));
    }

    private static List<String> parseCsvLine(String line) {
        List<String> out = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean inQuotes = false;
        for (int i = 0; i < line.length(); i++) {
            char ch = line.charAt(i);
            if (ch == '"') {
                inQuotes = !inQuotes;
            } else if (ch == ',' && !inQuotes) {
                out.add(cur.toString().trim());
                cur.setLength(0);
            } else {
                cur.append(ch);
            }
        }
        out.add(cur.toString().trim());
        return out;
    }

    @GetMapping("/admin/inventory")
    Map<String, Object> inventory() {
        Query q = new Query().with(Sort.by(Sort.Order.asc("stock")));
        return ok(enrichProducts(mongo.find(q, Document.class, "products")));
    }

    @GetMapping("/admin/inventory/low-stock")
    Map<String, Object> low() {
        Query q = Query.query(Criteria.where("stock").lte(10)).with(Sort.by(Sort.Order.asc("stock")));
        return ok(enrichProducts(mongo.find(q, Document.class, "products")));
    }

    @PatchMapping("/admin/inventory/{productId}")
    Map<String, Object> updateInventory(@PathVariable long productId, @RequestBody Map<String, Object> b) {
        int stock = Integer.parseInt(String.valueOf(b.getOrDefault("stock", 0)));
        Update u = new Update().set("stock", Math.max(0, stock)).set("updated_at", Instant.now().toString());
        if (b.containsKey("status")) {
            u.set("status", String.valueOf(b.get("status")).toUpperCase(Locale.ROOT));
        }
        mongo.updateFirst(Query.query(Criteria.where("id").is(productId)), u, "products");
        recordActivity("Admin", "Updated stock for product #" + productId + " to " + Math.max(0, stock), "update");
        return product(productId);
    }

    @GetMapping("/admin/orders")
    Map<String, Object> allOrders() {
        Map<Long, String> userNames = new HashMap<>();
        for (Document u : mongo.findAll(Document.class, "users")) {
            if (u.get("id") instanceof Number n) {
                userNames.put(n.longValue(), String.valueOf(sanitizeUser(u).get("name")));
            }
        }
        List<Map<String, Object>> out = mongo.find(new Query().with(Sort.by(Sort.Order.desc("created_at"))), Document.class, "orders").stream().map(o -> {
            Map<String, Object> m = toCleanMap(o);
            if (m.get("customer") == null || String.valueOf(m.get("customer")).isBlank()) {
                Object uid = m.get("user_id");
                if (uid instanceof Number n) m.put("customer", userNames.getOrDefault(n.longValue(), "Customer"));
            }
            Object items = m.get("items");
            m.put("items_count", items instanceof List<?> list ? list.size() : 0);
            return m;
        }).toList();
        return ok(out);
    }

    @PatchMapping("/admin/orders/{id}/status")
    Map<String, Object> orderStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        mongo.updateFirst(Query.query(Criteria.where("id").is(id)), new Update().set("status", b.get("status")), "orders");
        recordActivity("Admin", "Changed order #" + id + " status to " + b.get("status"), "update");
        return adminOrder(id);
    }

    @PatchMapping("/admin/orders/{id}/payment")
    Map<String, Object> payStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        mongo.updateFirst(Query.query(Criteria.where("id").is(id)), new Update().set("payment_status", b.get("paymentStatus")), "orders");
        recordActivity("Admin", "Changed order #" + id + " payment status to " + b.get("paymentStatus"), "update");
        return adminOrder(id);
    }

    @GetMapping("/admin/customers")
    Map<String, Object> customers() {
        List<Document> orders = mongo.findAll(Document.class, "orders");
        List<Document> users = mongo.find(new Query().with(Sort.by(Sort.Order.desc("id"))), Document.class, "users");
        List<Map<String, Object>> out = users.stream().map(u -> {
            Map<String, Object> m = sanitizeUser(u);
            long uid = u.get("id") instanceof Number n ? n.longValue() : -1L;
            List<Document> uo = orders.stream().filter(o -> o.get("user_id") instanceof Number n && n.longValue() == uid).toList();
            m.put("orders", uo.size());
            m.put("total_spent", uo.stream().mapToDouble(o -> toDouble(o.get("total"))).sum());
            m.put("last_login_at", u.get("last_login_at"));
            return m;
        }).toList();
        return ok(out);
    }

    @GetMapping("/admin/custom-orders")
    Map<String, Object> adminCustom() {
        return ok(toCleanList(mongo.find(new Query().with(Sort.by(Sort.Order.desc("created_at"))), Document.class, "custom_orders")));
    }

    @GetMapping("/admin/quotations")
    Map<String, Object> quotes() {
        return ok(toCleanList(mongo.find(new Query().with(Sort.by(Sort.Order.desc("created_at"))), Document.class, "quotations")));
    }

    @GetMapping("/admin/reviews")
    Map<String, Object> adminReviews() {
        Map<Long, String> userNames = new HashMap<>();
        for (Document u : mongo.findAll(Document.class, "users")) {
            if (u.get("id") instanceof Number n) userNames.put(n.longValue(), String.valueOf(sanitizeUser(u).get("name")));
        }
        Map<Long, String> prodNames = new HashMap<>();
        for (Document p : mongo.findAll(Document.class, "products")) {
            if (p.get("id") instanceof Number n) prodNames.put(n.longValue(), p.getString("name"));
        }
        List<Map<String, Object>> out = mongo.find(new Query().with(Sort.by(Sort.Order.desc("created_at"))), Document.class, "reviews").stream().map(r -> {
            Map<String, Object> m = toCleanMap(r);
            Object uid = m.get("user_id");
            Object pid = m.get("product_id");
            m.put("customer", uid instanceof Number n ? userNames.getOrDefault(n.longValue(), "Customer") : "Customer");
            m.put("product", pid instanceof Number n ? prodNames.getOrDefault(n.longValue(), "Product #" + n.longValue()) : "Product");
            m.put("comment", m.getOrDefault("body", ""));
            m.put("date", m.getOrDefault("created_at", ""));
            return m;
        }).toList();
        return ok(out);
    }

    @GetMapping("/admin/offers")
    Map<String, Object> offers() {
        List<Map<String, Object>> out = mongo.find(new Query().with(Sort.by(Sort.Order.desc("id"))), Document.class, "offers").stream().map(o -> {
            Map<String, Object> m = toCleanMap(o);
            boolean active = !Boolean.FALSE.equals(o.getBoolean("active"));
            m.put("active", active);
            m.put("status", active ? "Active" : "Inactive");
            m.put("min_order", toDouble(o.get("min_order")));
            m.put("used", o.get("used") instanceof Number n ? n.intValue() : 0);
            return m;
        }).toList();
        return ok(out);
    }

    @GetMapping("/admin/notifications")
    Map<String, Object> notifications() {
        Query q = Query.query(Criteria.where("audience").ne("CUSTOMER")).with(Sort.by(Sort.Order.desc("created_at")));
        List<Map<String, Object>> out = mongo.find(q, Document.class, "notifications").stream().map(n -> {
            Map<String, Object> m = toCleanMap(n);
            boolean read = Boolean.TRUE.equals(n.getBoolean("read_flag")) || Boolean.TRUE.equals(n.getBoolean("read"));
            m.put("read", read);
            m.put("msg", n.getOrDefault("msg", n.getOrDefault("message", "")));
            m.put("time", n.getOrDefault("time", n.getOrDefault("created_at", "")));
            return m;
        }).toList();
        return ok(out);
    }

    @GetMapping("/admin/users")
    Map<String, Object> admins() {
        return customers();
    }

    @GetMapping("/admin/settings")
    Map<String, Object> settings() {
        return ok(toCleanList(mongo.findAll(Document.class, "admin_settings")));
    }

    @GetMapping("/admin/activity-log")
    Map<String, Object> activity() {
        return ok(toCleanList(mongo.find(new Query().with(Sort.by(Sort.Order.desc("created_at"))), Document.class, "activity_log")));
    }

    @GetMapping("/admin/analytics/overview")
    Map<String, Object> overview() {
        return dashboard();
    }

    @GetMapping("/admin/analytics/revenue")
    Map<String, Object> ar() {
        Map<String, Double> byDate = new TreeMap<>(Comparator.reverseOrder());
        for (Document o : mongo.findAll(Document.class, "orders")) {
            String created = String.valueOf(o.getOrDefault("created_at", Instant.now().toString()));
            String day = created.length() >= 10 ? created.substring(0, 10) : created;
            byDate.merge(day, toDouble(o.get("total")), Double::sum);
        }
        return ok(byDate.entrySet().stream().map(e -> Map.<String, Object>of("report_date", e.getKey(), "revenue", e.getValue())).toList());
    }

    @GetMapping("/admin/analytics/orders")
    Map<String, Object> ao() {
        Map<String, Long> byStatus = new LinkedHashMap<>();
        for (Document o : mongo.findAll(Document.class, "orders")) {
            byStatus.merge(String.valueOf(o.getOrDefault("status", "Processing")), 1L, Long::sum);
        }
        return ok(byStatus.entrySet().stream().map(e -> Map.<String, Object>of("status", e.getKey(), "count", e.getValue())).toList());
    }

    @GetMapping("/admin/analytics/products")
    Map<String, Object> ap() {
        return ok(toCleanList(mongo.findAll(Document.class, "products")));
    }

    @GetMapping("/admin/analytics/customers")
    Map<String, Object> ac() {
        List<Document> orders = mongo.findAll(Document.class, "orders");
        List<Map<String, Object>> out = mongo.findAll(Document.class, "users").stream().map(u -> {
            long uid = ((Number) u.get("id")).longValue();
            List<Document> uo = orders.stream().filter(o -> o.get("user_id") instanceof Number n && n.longValue() == uid).toList();
            double spent = uo.stream().mapToDouble(o -> toDouble(o.get("total"))).sum();
            return Map.<String, Object>of(
                    "id", uid,
                    "name", sanitizeUser(u).get("name"),
                    "orders", uo.size(),
                    "total_spent", spent
            );
        }).toList();
        return ok(out);
    }

    @GetMapping("/admin/orders/{id}")
    Map<String, Object> adminOrder(@PathVariable long id) {
        return ok(toCleanMap(mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "orders")));
    }

    @PostMapping("/admin/orders/{id}/refund")
    Map<String, Object> refund(@PathVariable long id) {
        mongo.updateFirst(Query.query(Criteria.where("id").is(id)), new Update().set("status", "Returned").set("payment_status", "Refunded"), "orders");
        return adminOrder(id);
    }

    @GetMapping("/admin/custom-orders/{id}")
    Map<String, Object> adminCustomOne(@PathVariable long id) {
        return ok(toCleanMap(mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "custom_orders")));
    }

    @PatchMapping("/admin/custom-orders/{id}/status")
    Map<String, Object> customStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        String newStatus = String.valueOf(b.get("status"));
        mongo.updateFirst(Query.query(Criteria.where("id").is(id)), new Update().set("status", newStatus).set("updated_at", Instant.now().toString()), "custom_orders");
        Document co = mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "custom_orders");
        if (co != null) {
            Long customerUid = co.get("user_id") instanceof Number n ? n.longValue() : resolveUserIdByEmail(co.get("email"));
            String prodName = String.valueOf(co.getOrDefault("product", "your custom order"));
            String msg = "In Review".equalsIgnoreCase(newStatus)
                    ? "Our artisan team is now reviewing your custom bulk order request #" + id + " for " + prodName + "."
                    : "Your custom bulk order request #" + id + " (" + prodName + ") status was updated to " + newStatus + ".";
            createRichNotification(customerUid, "CUSTOMER", "📋", "Custom Order Update", msg,
                    Map.of("action_type", "CUSTOM_ORDER_STATUS", "custom_order_id", id,
                           "customer_email", co.get("email") != null ? String.valueOf(co.get("email")) : ""));
        }
        return adminCustomOne(id);
    }

    @PostMapping("/admin/custom-orders/{id}/quote")
    Map<String, Object> customQuote(@PathVariable long id, @RequestBody Map<String, Object> b) {
        Document customOrder = mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "custom_orders");
        Long customerUid = (customOrder != null && customOrder.get("user_id") instanceof Number n)
                ? n.longValue()
                : (customOrder != null ? resolveUserIdByEmail(customOrder.get("email")) : (b.get("userId") instanceof Number n2 ? n2.longValue() : null));
        String customerEmail = customOrder != null && customOrder.get("email") != null ? String.valueOf(customOrder.get("email")) : "";
        String customerName = customOrder != null && customOrder.get("name") != null ? String.valueOf(customOrder.get("name")) : "Customer";
        String productName = customOrder != null && customOrder.get("product") != null ? String.valueOf(customOrder.get("product")) : "Custom Brass Order";
        Object qty = customOrder != null ? customOrder.get("quantity") : b.get("quantity");
        double amount = toDouble(b.get("amount"));
        String validity = String.valueOf(b.getOrDefault("validity", "30"));
        String deliveryDays = String.valueOf(b.getOrDefault("deliveryDays", "45"));
        String notes = b.get("notes") != null ? String.valueOf(b.get("notes")) : "";
        String now = Instant.now().toString();

        long qid = nextSeq("quotations");
        Document q = new Document("_id", qid).append("id", qid)
                .append("custom_order_id", id)
                .append("user_id", customerUid)
                .append("customer_name", customerName)
                .append("customer_email", customerEmail)
                .append("product", productName)
                .append("quantity", qty)
                .append("amount", amount)
                .append("validity", validity)
                .append("delivery_days", deliveryDays)
                .append("notes", notes)
                .append("status", "Sent")
                .append("history", List.of(new Document("actor", "ADMIN").append("action", "QUOTED").append("amount", amount).append("notes", notes).append("at", now)))
                .append("created_at", now)
                .append("updated_at", now);
        mongo.save(q, "quotations");
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(id)),
                new Update().set("status", "Quoted").set("latest_quotation_id", qid).set("updated_at", now),
                "custom_orders"
        );

        String notifMsg = "Quotation #" + qid + " of ₹" + Math.round(amount) + " for " + productName
                + (qty != null ? " (Qty: " + qty + ")" : "")
                + " · Delivery: " + deliveryDays + " days · Valid for " + validity + " days. Review to Accept, Renegotiate, or Reject.";
        Map<String, Object> extra = new LinkedHashMap<>();
        extra.put("action_type", "QUOTATION_REVIEW");
        extra.put("quotation_id", qid);
        extra.put("custom_order_id", id);
        if (!customerEmail.isEmpty()) extra.put("customer_email", customerEmail);
        extra.put("details", Map.of(
                "quotationId", qid,
                "customOrderId", id,
                "product", productName,
                "quantity", qty != null ? qty : "",
                "amount", amount,
                "validity", validity,
                "deliveryDays", deliveryDays,
                "notes", notes,
                "status", "Sent"
        ));
        createRichNotification(customerUid, "CUSTOMER", "🧾", "Quotation Ready: " + productName, notifMsg, extra);
        recordActivity("Admin", "Sent quotation #" + qid + " (₹" + Math.round(amount) + ") for custom order #" + id, "add");
        return ok(enrichQuotation(q));
    }

    @GetMapping("/admin/reviews/{id}")
    Map<String, Object> adminReview(@PathVariable long id) {
        return ok(toCleanMap(mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "reviews")));
    }

    @PatchMapping("/admin/reviews/{id}/status")
    Map<String, Object> adminReviewStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        Document existing = mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "reviews");
        mongo.updateFirst(Query.query(Criteria.where("id").is(id)), new Update().set("status", b.get("status")), "reviews");
        if (existing != null && existing.get("product_id") instanceof Number n) {
            recomputeProductRating(n.longValue());
        }
        return adminReview(id);
    }

    @DeleteMapping("/admin/reviews/{id}")
    Map<String, Object> adminReviewDelete(@PathVariable long id) {
        Document existing = mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "reviews");
        mongo.remove(Query.query(Criteria.where("id").is(id)), "reviews");
        if (existing != null && existing.get("product_id") instanceof Number n) {
            recomputeProductRating(n.longValue());
        }
        return ok("Deleted");
    }

    @PostMapping("/admin/offers")
    Map<String, Object> adminOfferCreate(@RequestBody Map<String, Object> b) {
        long id = nextSeq("offers");
        boolean active = !Boolean.FALSE.equals(b.get("active"));
        Document doc = new Document("_id", id).append("id", id)
                .append("code", String.valueOf(b.getOrDefault("code", "")).trim().toUpperCase(Locale.ROOT))
                .append("title", b.get("title"))
                .append("discount_type", b.getOrDefault("discountType", "PERCENTAGE"))
                .append("discount_value", toDouble(b.get("discountValue")))
                .append("min_order", toDouble(b.get("minOrder")))
                .append("validity", b.getOrDefault("validity", "No expiry"))
                .append("used", 0)
                .append("active", active)
                .append("created_at", Instant.now().toString());
        mongo.save(doc, "offers");
        recordActivity("Admin", "Created offer code " + doc.getString("code"), "add");
        return offers();
    }

    @PutMapping("/admin/offers/{id}")
    Map<String, Object> adminOfferUpdate(@PathVariable long id, @RequestBody Map<String, Object> b) {
        boolean active = !Boolean.FALSE.equals(b.get("active"));
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(id)),
                new Update()
                        .set("code", String.valueOf(b.getOrDefault("code", "")).trim().toUpperCase(Locale.ROOT))
                        .set("title", b.get("title"))
                        .set("discount_type", b.getOrDefault("discountType", "PERCENTAGE"))
                        .set("discount_value", toDouble(b.get("discountValue")))
                        .set("min_order", toDouble(b.get("minOrder")))
                        .set("validity", b.getOrDefault("validity", "No expiry"))
                        .set("active", active),
                "offers"
        );
        return offers();
    }

    @DeleteMapping("/admin/offers/{id}")
    Map<String, Object> adminOfferDelete(@PathVariable long id) {
        mongo.remove(Query.query(Criteria.where("id").is(id)), "offers");
        recordActivity("Admin", "Deleted offer #" + id, "delete");
        return ok("Deleted");
    }

    @PatchMapping("/admin/offers/{id}/status")
    Map<String, Object> adminOfferStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        boolean active = b.containsKey("active")
                ? Boolean.parseBoolean(String.valueOf(b.get("active")))
                : "ACTIVE".equalsIgnoreCase(String.valueOf(b.get("status")));
        mongo.updateFirst(Query.query(Criteria.where("id").is(id)), new Update().set("active", active), "offers");
        return offers();
    }

    @PatchMapping("/admin/notifications/{id}/read")
    Map<String, Object> adminNotificationRead(@PathVariable long id) {
        mongo.updateFirst(Query.query(Criteria.where("id").is(id)), new Update().set("read_flag", true).set("read", true), "notifications");
        return ok("Read");
    }

    @PatchMapping("/admin/notifications/read-all")
    Map<String, Object> adminNotificationsReadAll() {
        mongo.updateMulti(new Query(), new Update().set("read_flag", true).set("read", true), "notifications");
        return ok("All read");
    }

    @PostMapping("/admin/users")
    Map<String, Object> adminUserCreate(@RequestBody Map<String, Object> b) {
        String email = String.valueOf(b.get("email")).trim().toLowerCase(Locale.ROOT);
        String[] parts = splitName(b.get("name"), email);
        long id = nextSeq("users");
        Document user = new Document("_id", id).append("id", id)
                .append("first_name", parts[0]).append("last_name", parts[1])
                .append("email", email)
                .append("password_hash", enc.encode(String.valueOf(b.get("password"))))
                .append("role", b.getOrDefault("role", "STAFF"))
                .append("email_verified", true).append("account_locked", false)
                .append("created_at", Instant.now().toString()).append("updated_at", Instant.now().toString());
        mongo.save(user, "users");
        return admins();
    }

    @PutMapping("/admin/users/{id}")
    Map<String, Object> adminUserUpdate(@PathVariable long id, @RequestBody Map<String, Object> b) {
        String[] parts = splitName(b.get("name"), null);
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(id)),
                new Update().set("first_name", parts[0]).set("last_name", parts[1])
                        .set("email", b.get("email")).set("role", b.get("role"))
                        .set("updated_at", Instant.now().toString()),
                "users"
        );
        return admins();
    }

    @DeleteMapping("/admin/users/{id}")
    Map<String, Object> adminUserDelete(@PathVariable long id) {
        mongo.remove(Query.query(Criteria.where("id").is(id)), "users");
        return ok("Deleted");
    }

    @PatchMapping("/admin/users/{id}/status")
    Map<String, Object> adminUserStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        boolean locked = !"ACTIVE".equalsIgnoreCase(String.valueOf(b.get("status")));
        mongo.updateFirst(Query.query(Criteria.where("id").is(id)), new Update().set("account_locked", locked), "users");
        return admins();
    }

    @PutMapping("/admin/settings")
    Map<String, Object> adminSettingsSave(@RequestBody Map<String, Object> b) {
        b.forEach((k, v) -> mongo.save(new Document("_id", k).append("setting_key", k).append("setting_value", String.valueOf(v)), "admin_settings"));
        return settings();
    }

    @PutMapping("/admin/settings/password")
    Map<String, Object> adminPassword(@RequestHeader(value = "Authorization", required = false) String h, @RequestBody Map<String, Object> b) {
        Long u = auth(h);
        if (u == null) return fail("Authentication required");
        mongo.updateFirst(Query.query(Criteria.where("id").is(u)), new Update().set("password_hash", enc.encode(String.valueOf(b.get("newPassword")))), "users");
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
        String[] palette = {"#8B6318", "#C4991E", "#A67C32", "#5C4010", "#D4AF37", "#78716C", "#B08D57"};
        List<Document> cats = mongo.findAll(Document.class, "categories");
        List<Map<String, Object>> raw = new ArrayList<>();
        long totalProducts = 0;
        for (Document c : cats) {
            long count = mongo.count(Query.query(Criteria.where("category_id").is(c.get("id"))), "products");
            totalProducts += count;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", c.get("id"));
            m.put("name", c.getString("name"));
            m.put("product_count", count);
            raw.add(m);
        }
        raw.sort((a, b) -> Long.compare(((Number) b.get("product_count")).longValue(), ((Number) a.get("product_count")).longValue()));
        for (int i = 0; i < raw.size(); i++) {
            Map<String, Object> m = raw.get(i);
            long count = ((Number) m.get("product_count")).longValue();
            int pct = totalProducts > 0 ? (int) Math.round((count * 100.0) / totalProducts) : 0;
            m.put("value", pct);
            m.put("color", palette[i % palette.length]);
        }
        return ok(raw);
    }

    @GetMapping("/admin/customers/{id}")
    Map<String, Object> customer(@PathVariable long id) {
        return ok(sanitizeUser(mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "users")));
    }

    @GetMapping("/admin/customers/{id}/orders")
    Map<String, Object> customerOrders(@PathVariable long id) {
        Query q = Query.query(Criteria.where("user_id").is(id)).with(Sort.by(Sort.Order.desc("created_at")));
        return ok(toCleanList(mongo.find(q, Document.class, "orders")));
    }

    @PatchMapping("/admin/customers/{id}/status")
    Map<String, Object> customerStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        boolean locked = !"ACTIVE".equalsIgnoreCase(String.valueOf(b.get("status")));
        mongo.updateFirst(Query.query(Criteria.where("id").is(id)), new Update().set("account_locked", locked), "users");
        return customer(id);
    }

    @GetMapping("/admin/quotations/{id}")
    Map<String, Object> adminQuotation(@PathVariable long id) {
        return ok(toCleanMap(mongo.findOne(Query.query(Criteria.where("id").is(id)), Document.class, "quotations")));
    }

    @PostMapping("/admin/quotations")
    Map<String, Object> adminQuotationCreate(@RequestBody Map<String, Object> b) {
        long id = nextSeq("quotations");
        Document doc = new Document("_id", id).append("id", id)
                .append("custom_order_id", b.get("customOrderId"))
                .append("user_id", b.get("userId"))
                .append("amount", b.get("amount"))
                .append("notes", b.get("notes"))
                .append("status", b.getOrDefault("status", "Draft"))
                .append("created_at", Instant.now().toString());
        mongo.save(doc, "quotations");
        return quotes();
    }

    @PutMapping("/admin/quotations/{id}")
    Map<String, Object> adminQuotationUpdate(@PathVariable long id, @RequestBody Map<String, Object> b) {
        mongo.updateFirst(
                Query.query(Criteria.where("id").is(id)),
                new Update().set("amount", b.get("amount")).set("notes", b.get("notes"))
                        .set("status", b.getOrDefault("status", "Draft")),
                "quotations"
        );
        return adminQuotation(id);
    }

    @PatchMapping("/admin/quotations/{id}/status")
    Map<String, Object> adminQuotationStatus(@PathVariable long id, @RequestBody Map<String, Object> b) {
        mongo.updateFirst(Query.query(Criteria.where("id").is(id)), new Update().set("status", b.get("status")), "quotations");
        return adminQuotation(id);
    }
}

/** Enforces server-side authorization for every admin API route. */
@Configuration
class AdminApiAuthorizationConfig implements WebMvcConfigurer {
    private final MongoTemplate mongo;
    private final JwtHelper jwt;

    AdminApiAuthorizationConfig(MongoTemplate mongo, JwtHelper jwt) {
        this.mongo = mongo;
        this.jwt = jwt;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
                if ("OPTIONS".equalsIgnoreCase(request.getMethod())) return true;
                if (!request.getRequestURI().startsWith(request.getContextPath() + "/api/admin/")) return true;
                Long userId = jwt.extractUserId(request.getHeader("Authorization"));
                if (userId == null) {
                    response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                    response.setContentType("application/json");
                    response.getWriter().write("{\"success\":false,\"message\":\"Authentication required\"}");
                    return false;
                }
                Document user = mongo.findOne(Query.query(Criteria.where("id").is(userId)), Document.class, "users");
                if (user == null || Boolean.TRUE.equals(user.getBoolean("account_locked"))) {
                    response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                    response.setContentType("application/json");
                    response.getWriter().write("{\"success\":false,\"message\":\"Authentication required\"}");
                    return false;
                }
                String role = user.getString("role") == null ? "" : user.getString("role").trim().toUpperCase(Locale.ROOT);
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
