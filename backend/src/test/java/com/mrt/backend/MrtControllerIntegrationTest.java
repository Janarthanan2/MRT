package com.mrt.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import static org.hamcrest.Matchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(classes = MrtBackendApplication.class)
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "spring.data.mongodb.database=mrt_test",
        "de.flapdoodle.mongodb.embedded.version=7.0.14",
        "mrt.ml.auto-start=false"
})
class MrtControllerIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void publicStoreEndpointsReturnSeededCatalogAndConfig() throws Exception {
        mockMvc.perform(get("/api/categories"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data", isA(java.util.List.class)));

        mockMvc.perform(get("/api/products"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data", isA(java.util.List.class)));

        mockMvc.perform(get("/api/store/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.paymentMethods", hasSize(greaterThanOrEqualTo(3))));

        mockMvc.perform(get("/api/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.mongodb").value("CONNECTED"));
    }

    @Test
    void registerLoginAdminAuthAndGridFsUploadWork() throws Exception {
        String registerBody = """
                {"name":"Asha Nair","email":"asha.nair@example.com","password":"password123","phone":"9876543210"}
                """;
        MvcResult regResult = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(registerBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.user.name").value("Asha Nair"))
                .andExpect(jsonPath("$.data.user.role").value("CUSTOMER"))
                .andReturn();

        JsonNode regJson = objectMapper.readTree(regResult.getResponse().getContentAsString());
        String customerToken = regJson.path("data").path("token").asText();

        mockMvc.perform(get("/api/admin/products"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/admin/products")
                        .header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isForbidden());

        String adminLogin = """
                {"email":"admin@mrtmetalmart.in","password":"admin123"}
                """;
        MvcResult adminResult = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(adminLogin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.user.role").value("SUPER_ADMIN"))
                .andReturn();

        String adminToken = objectMapper.readTree(adminResult.getResponse().getContentAsString())
                .path("data").path("token").asText();

        mockMvc.perform(get("/api/admin/products")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        MockMultipartFile file = new MockMultipartFile(
                "file", "lamp.png", "image/png", new byte[]{1, 2, 3, 4}
        );
        MvcResult uploadResult = mockMvc.perform(multipart("/api/admin/uploads")
                        .file(file)
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.url", startsWith("/api/media/")))
                .andReturn();

        String mediaUrl = objectMapper.readTree(uploadResult.getResponse().getContentAsString())
                .path("data").path("url").asText();

        mockMvc.perform(get(mediaUrl))
                .andExpect(status().isOk())
                .andExpect(content().contentType("image/png"))
                .andExpect(content().bytes(new byte[]{1, 2, 3, 4}));

        // CMS Theme & Page Draft/Publish/Rollback flow
        mockMvc.perform(get("/api/cms/theme"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.storeName").value("MRT Metal Mart"));

        mockMvc.perform(put("/api/admin/cms/theme")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"storeName\":\"MRT Heritage Brass\",\"colors\":{\"primaryBrass\":\"#996515\"}}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.storeName").value("MRT Heritage Brass"));

        mockMvc.perform(get("/api/cms/theme"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.colors.primaryBrass").value("#996515"));

        // Save draft -> public still sees published, preview=draft sees draft
        String draftPayload = """
                {"title":"FAQ Updated","sections":[{"id":"faq-1","type":"faq_list","order":1,"visible":true,"content":{"heading":"Draft FAQ Heading","items":[]},"ui":{"backgroundVariant":"warm"}}]}
                """;
        mockMvc.perform(put("/api/admin/cms/pages/faq")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(draftPayload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("DRAFT"));

        mockMvc.perform(get("/api/cms/pages/faq"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.sections[0].content.heading").value("Frequently Asked Questions"));

        mockMvc.perform(get("/api/cms/pages/faq?preview=draft")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.sections[0].content.heading").value("Draft FAQ Heading"));

        // Publish -> public sees new heading & revision is created
        mockMvc.perform(post("/api/admin/cms/pages/faq/publish")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("PUBLISHED"));

        mockMvc.perform(get("/api/cms/pages/faq"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.sections[0].content.heading").value("Draft FAQ Heading"));

        MvcResult revsResult = mockMvc.perform(get("/api/admin/cms/pages/faq/revisions")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(greaterThanOrEqualTo(1))))
                .andReturn();

        long revId = objectMapper.readTree(revsResult.getResponse().getContentAsString())
                .path("data").get(0).path("id").asLong();

        mockMvc.perform(post("/api/admin/cms/pages/faq/rollback/" + revId)
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("PUBLISHED"));

        // Category Excel (.xlsx) template & bulk upload
        mockMvc.perform(get("/api/admin/categories/template")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());

        byte[] xlsxBytes;
        try (XSSFWorkbook wb = new XSSFWorkbook(); java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream()) {
            Sheet sheet = wb.createSheet("Categories");
            Row h = sheet.createRow(0);
            h.createCell(0).setCellValue("Name");
            h.createCell(1).setCellValue("Description");
            Row r1 = sheet.createRow(1);
            r1.createCell(0).setCellValue("Kerala Temple Bells");
            r1.createCell(1).setCellValue("Hand-cast bronze and brass temple bells");
            wb.write(bos);
            xlsxBytes = bos.toByteArray();
        }

        MockMultipartFile excelFile = new MockMultipartFile(
                "file", "categories.xlsx",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                xlsxBytes
        );
        mockMvc.perform(multipart("/api/admin/categories/import")
                        .file(excelFile)
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.imported").value(1));

        // Custom Bulk Order -> Admin Quote -> Customer Reviewable Notification -> Renegotiate -> Re-Quote -> Accept
        MvcResult customOrderRes = mockMvc.perform(post("/api/custom-orders")
                        .header("Authorization", "Bearer " + customerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Asha Nair\",\"email\":\"asha.nair@example.com\",\"phone\":\"9876543210\",\"product\":\"100 Temple Brass Lamps\",\"qty\":100,\"details\":\"Custom engraved base\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andReturn();
        long customOrderId = objectMapper.readTree(customOrderRes.getResponse().getContentAsString())
                .path("data").path("id").asLong();

        MvcResult quoteRes = mockMvc.perform(post("/api/admin/custom-orders/" + customOrderId + "/quote")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"amount\":180000,\"validity\":\"30\",\"deliveryDays\":\"45\",\"notes\":\"Includes velvet gift boxes\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("Sent"))
                .andReturn();
        long quoteId = objectMapper.readTree(quoteRes.getResponse().getContentAsString())
                .path("data").path("id").asLong();

        // Customer receives reviewable notification with full quotation details
        mockMvc.perform(get("/api/notifications")
                        .header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].action_type").value("QUOTATION_REVIEW"))
                .andExpect(jsonPath("$.data[0].quotation.amount").value(180000.0))
                .andExpect(jsonPath("$.data[0].quotation.status").value("Sent"));

        // Customer renegotiates
        mockMvc.perform(post("/api/quotations/" + quoteId + "/renegotiate")
                        .header("Authorization", "Bearer " + customerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"proposedAmount\":165000,\"message\":\"Can we do 1.65L for 100 units?\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("Renegotiation Requested"))
                .andExpect(jsonPath("$.data.customer_counter_amount").value(165000.0));

        // Customer can also accept a revised quotation
        MvcResult revisedRes = mockMvc.perform(post("/api/admin/custom-orders/" + customOrderId + "/quote")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"amount\":170000,\"validity\":\"15\",\"deliveryDays\":\"40\",\"notes\":\"Revised festival bulk rate\"}"))
                .andExpect(status().isOk())
                .andReturn();
        long revisedId = objectMapper.readTree(revisedRes.getResponse().getContentAsString())
                .path("data").path("id").asLong();

        mockMvc.perform(post("/api/quotations/" + revisedId + "/accept")
                        .header("Authorization", "Bearer " + customerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("Accepted"));

        // Customer can reject a quotation
        MvcResult rejectQuoteRes = mockMvc.perform(post("/api/admin/custom-orders/" + customOrderId + "/quote")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"amount\":220000,\"validity\":\"10\",\"deliveryDays\":\"60\",\"notes\":\"Alternate tier\"}"))
                .andExpect(status().isOk())
                .andReturn();
        long rejectQuoteId = objectMapper.readTree(rejectQuoteRes.getResponse().getContentAsString())
                .path("data").path("id").asLong();

        mockMvc.perform(post("/api/quotations/" + rejectQuoteId + "/reject")
                        .header("Authorization", "Bearer " + customerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"Exceeds budget\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("Rejected"));
    }
}
