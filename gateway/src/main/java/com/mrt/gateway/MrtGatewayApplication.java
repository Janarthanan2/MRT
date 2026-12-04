package com.mrt.gateway;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.gateway.server.mvc.filter.BeforeFilterFunctions;
import org.springframework.cloud.gateway.server.mvc.handler.GatewayRouterFunctions;
import org.springframework.cloud.gateway.server.mvc.handler.HandlerFunctions;
import org.springframework.cloud.gateway.server.mvc.predicate.GatewayRequestPredicates;
import org.springframework.context.annotation.Bean;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.web.filter.CorsFilter;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.function.RouterFunction;
import org.springframework.web.servlet.function.ServerResponse;

import javax.crypto.SecretKey;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.*;

@SpringBootApplication
public class MrtGatewayApplication {

    public static void main(String[] args) {
        SpringApplication.run(MrtGatewayApplication.class, args);
    }

    @Bean
    public RestClient.Builder gatewayRestClientBuilder() {
        return RestClient.builder().requestFactory(new SimpleClientHttpRequestFactory());
    }

    @Bean
    public RouterFunction<ServerResponse> gatewayRoutes(
            @Value("${mrt.gateway.backend-url:http://127.0.0.1:8081}") String backendUrl,
            @Value("${mrt.gateway.ml-url:http://127.0.0.1:8000}") String mlUrl
    ) {
        String normalizedBackend = backendUrl.replaceAll("/+$", "");
        String normalizedMl = mlUrl.replaceAll("/+$", "");

        return GatewayRouterFunctions.route("ml-service")
                .route(GatewayRequestPredicates.path("/api/admin/ml/**"), HandlerFunctions.http(normalizedMl))
                .before(BeforeFilterFunctions.stripPrefix(3))
                .build()
                .and(GatewayRouterFunctions.route("backend-service")
                        .route(GatewayRequestPredicates.path("/api/**"), HandlerFunctions.http(normalizedBackend))
                        .build());
    }

    @Bean
    @Order(Ordered.HIGHEST_PRECEDENCE)
    public CorsFilter corsFilter(@Value("${mrt.gateway.cors-origins}") String origins) {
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
    @Order(Ordered.HIGHEST_PRECEDENCE + 1)
    public OncePerRequestFilter gatewayJwtAuthFilter(@Value("${mrt.jwt.secret}") String jwtSecret) {
        SecretKey key = Keys.hmacShaKeyFor(padSecret(jwtSecret).getBytes(StandardCharsets.UTF_8));
        return new OncePerRequestFilter() {
            @Override
            protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
                    throws ServletException, IOException {
                String requestId = Optional.ofNullable(req.getHeader("X-Request-Id")).filter(s -> !s.isBlank())
                        .orElseGet(() -> UUID.randomUUID().toString());
                res.setHeader("X-Request-Id", requestId);

                String path = req.getRequestURI();
                if (HttpMethod.OPTIONS.matches(req.getMethod()) || !path.startsWith("/api/admin/")) {
                    chain.doFilter(req, res);
                    return;
                }

                String auth = req.getHeader("Authorization");
                if (auth == null || !auth.startsWith("Bearer ")) {
                    writeJsonError(res, HttpServletResponse.SC_UNAUTHORIZED, "Authentication required");
                    return;
                }

                try {
                    String token = auth.substring(7).trim();
                    Claims claims = Jwts.parser().verifyWith(key).build().parseSignedClaims(token).getPayload();
                    String role = String.valueOf(claims.get("role", String.class)).toUpperCase(Locale.ROOT);
                    if (!"ADMIN".equals(role) && !"SUPER_ADMIN".equals(role)) {
                        writeJsonError(res, HttpServletResponse.SC_FORBIDDEN, "Admin access required");
                        return;
                    }
                    String userId = claims.getSubject();
                    HttpServletRequest wrapped = new HttpServletRequestWrapper(req) {
                        @Override
                        public String getHeader(String name) {
                            if ("X-Request-Id".equalsIgnoreCase(name)) return requestId;
                            if ("X-User-Id".equalsIgnoreCase(name)) return userId;
                            if ("X-User-Role".equalsIgnoreCase(name)) return role;
                            return super.getHeader(name);
                        }
                    };
                    chain.doFilter(wrapped, res);
                } catch (Exception ex) {
                    writeJsonError(res, HttpServletResponse.SC_UNAUTHORIZED, "Invalid or expired token");
                }
            }
        };
    }

    private static String padSecret(String raw) {
        String s = raw == null ? "" : raw;
        while (s.length() < 32) {
            s = s + "0";
        }
        return s;
    }

    private static void writeJsonError(HttpServletResponse res, int status, String message) throws IOException {
        res.setStatus(status);
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        res.getWriter().write("{\"success\":false,\"message\":\"" + message.replace("\"", "\\\"") + "\"}");
    }
}
