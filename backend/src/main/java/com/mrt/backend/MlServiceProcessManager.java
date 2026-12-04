package com.mrt.backend;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.TimeUnit;

/**
 * Automatically starts and manages the Python FastAPI ML v2 microservice
 * alongside the Spring Boot backend, and stops it cleanly on shutdown.
 */
@Component
public class MlServiceProcessManager {
    private static final Logger log = LoggerFactory.getLogger(MlServiceProcessManager.class);

    private final boolean autoStart;
    private final String mlBaseUrl;
    private final String mlDir;
    private final String pythonCmd;
    private final String host;
    private final int port;
    private final RestClient healthClient;

    private volatile Process mlProcess;

    public MlServiceProcessManager(
            @Value("${mrt.ml.auto-start:true}") boolean autoStart,
            @Value("${mrt.ml.base-url:http://127.0.0.1:8000}") String mlBaseUrl,
            @Value("${mrt.ml.dir:../ml_service}") String mlDir,
            @Value("${mrt.ml.python:python}") String pythonCmd,
            @Value("${mrt.ml.host:127.0.0.1}") String host,
            @Value("${mrt.ml.port:8000}") int port
    ) {
        this.autoStart = autoStart;
        this.mlBaseUrl = mlBaseUrl.replaceAll("/+$", "");
        this.mlDir = mlDir;
        this.pythonCmd = pythonCmd;
        this.host = host;
        this.port = port;

        SimpleClientHttpRequestFactory rf = new SimpleClientHttpRequestFactory();
        rf.setConnectTimeout(1000);
        rf.setReadTimeout(1000);
        this.healthClient = RestClient.builder().requestFactory(rf).baseUrl(this.mlBaseUrl).build();
    }

    @PostConstruct
    public void startIfEnabled() {
        if (!autoStart) {
            log.info("ML service auto-start is disabled (mrt.ml.auto-start=false).");
            return;
        }
        if (isHealthy()) {
            log.info("ML service is already running at {}.", mlBaseUrl);
            return;
        }

        Path resolvedDir = resolveMlDirectory();
        if (resolvedDir == null) {
            log.warn("Could not locate ml_service directory (configured: '{}'). Skipping ML auto-start.", mlDir);
            return;
        }

        try {
            ProcessBuilder pb = new ProcessBuilder(
                    pythonCmd, "-m", "uvicorn", "app:app",
                    "--host", host,
                    "--port", String.valueOf(port)
            );
            pb.directory(resolvedDir.toFile());
            pb.redirectErrorStream(true);

            log.info("Starting ML v2 service from {} on {}:{}...", resolvedDir, host, port);
            Process proc = pb.start();
            this.mlProcess = proc;

            Thread logThread = new Thread(() -> drainLogs(proc), "ml-service-logs");
            logThread.setDaemon(true);
            logThread.start();

            waitUntilReady(proc);
        } catch (Exception ex) {
            log.warn("Failed to auto-start ML service: {}", ex.getMessage());
        }
    }

    @PreDestroy
    public void stop() {
        Process proc = this.mlProcess;
        if (proc == null || !proc.isAlive()) {
            return;
        }
        log.info("Stopping managed ML v2 service (pid={})...", proc.pid());
        proc.descendants().forEach(ProcessHandle::destroy);
        proc.destroy();
        try {
            if (!proc.waitFor(3, TimeUnit.SECONDS)) {
                proc.descendants().forEach(ProcessHandle::destroyForcibly);
                proc.destroyForcibly();
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            proc.destroyForcibly();
        }
    }

    private Path resolveMlDirectory() {
        for (Path candidate : List.of(Path.of(mlDir), Path.of("ml_service"), Path.of("..", "ml_service"))) {
            Path normalized = candidate.toAbsolutePath().normalize();
            if (Files.isDirectory(normalized) && Files.exists(normalized.resolve("app.py"))) {
                return normalized;
            }
        }
        return null;
    }

    private boolean isHealthy() {
        try {
            String res = healthClient.get().uri("/health").retrieve().body(String.class);
            return res != null && res.contains("healthy");
        } catch (Exception ignored) {
            return false;
        }
    }

    private void waitUntilReady(Process proc) {
        long deadline = System.currentTimeMillis() + 15_000;
        while (System.currentTimeMillis() < deadline && proc.isAlive()) {
            if (isHealthy()) {
                log.info("ML v2 service is healthy and ready at {}.", mlBaseUrl);
                return;
            }
            try {
                Thread.sleep(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
        }
        if (proc.isAlive()) {
            log.warn("ML v2 service started (pid={}) but /health did not respond within 15s.", proc.pid());
        } else {
            log.warn("ML v2 service exited prematurely with code {}.", proc.exitValue());
        }
    }

    private void drainLogs(Process proc) {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(proc.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                log.info("[ML] {}", line);
            }
        } catch (Exception ignored) {
        }
    }
}
