package in.mrt;

import org.bson.Document;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;

import java.time.Instant;
import java.util.List;
import java.util.Map;

@Configuration
public class DataSeeder {

    @Bean
    CommandLineRunner seed(
            MongoTemplate mongo,
            @Value("${mrt.seed.default-products:false}") boolean seedDefaultProducts
    ) {
        return args -> {
            if (mongo.count(new Query(), "categories") == 0) {
                String[] cats = {
                        "Brass Pooja Items",
                        "Brass Lamps & Diyas",
                        "Brass Statues & Idols",
                        "Brass Home Décor",
                        "Brass Vessels & Traditional Items",
                        "Brass Gifts",
                        "Indian Antiques",
                        "Antique-Style Collectibles"
                };
                for (String name : cats) {
                    long id = nextSeq(mongo, "categories");
                    Document doc = new Document("_id", id)
                            .append("id", id)
                            .append("name", name)
                            .append("active", true)
                            .append("status", "ACTIVE");
                    mongo.save(doc, "categories");
                }
            }

            if (seedDefaultProducts && mongo.count(new Query(), "products") == 0) {
                add(mongo, "Dancing Ganesha Brass Idol", 3L, 2499, 3299, 48, true, "Bestseller", "Puja & Festivals");
                add(mongo, "Traditional Brass Puja Thali Set", 1L, 1899, 2499, 32, true, null, "Daily Puja");
                add(mongo, "Antique Brass Hanging Diya", 2L, 1299, null, 25, true, "New Arrival", "Diwali & Puja");
                add(mongo, "Brass Urli Bowl — Floral Rim", 4L, 3299, 4199, 18, true, null, "Home Décor");
                add(mongo, "Engraved Brass Kalash", 5L, 1499, null, 20, true, null, "Religious Ceremonies");
                add(mongo, "Brass Krishna Flute Player Idol", 3L, 2899, null, 16, true, "Top Rated", "Janmashtami & Gifting");
                add(mongo, "Brass Temple Bell — Medium", 1L, 799, 999, 40, true, null, "Daily Puja");
                add(mongo, "Brass Plate — Madhubani Motif", 6L, 1899, null, 22, true, null, "Corporate & Festival Gifts");
                add(mongo, "Kuthu Vilakku — Antique Brass Lamp", 2L, 4499, null, 0, false, "Limited Stock", "Weddings & Temples");
                add(mongo, "Peacock Brass Incense Holder", 1L, 599, null, 50, true, null, "Daily Puja");
                add(mongo, "Brass Lakshmi Idol — Seated Pose", 3L, 3199, null, 14, true, null, "Diwali & Housewarming");
                add(mongo, "Mughal Brass Jewelry Box", 8L, 1799, 2299, 19, true, null, "Gifting");
            }

            if (mongo.count(new Query(), "store_config") == 0) {
                Document cfg = new Document("_id", "default")
                        .append("storeName", "MRT Metal Mart")
                        .append("currency", "INR")
                        .append("currencySymbol", "₹")
                        .append("paymentMethods", List.of("Visa", "Mastercard", "UPI", "Paytm", "NetBanking"))
                        .append("supportEmail", "support@mrtmetalmart.in");
                mongo.save(cfg, "store_config");
            }

            if (mongo.count(new Query(), "site_theme") == 0) {
                Document theme = new Document("_id", "default")
                        .append("storeName", "MRT Metal Mart")
                        .append("tagline", "Handcrafted Kerala Brass & Bell-Metal Heritage · Since 1962")
                        .append("logoUrl", "")
                        .append("announcementBar", new Document("enabled", true)
                                .append("text", "Free Shipping across India on orders above ₹1,999 · Handcrafted in Kerala")
                                .append("link", "catalog")
                                .append("bgColor", "#8B6318")
                                .append("textColor", "#FFFFFF"))
                        .append("colors", new Document("primaryBrass", "#8B6318")
                                .append("accentGold", "#C4991E")
                                .append("background", "#FAF7F2")
                                .append("surface", "#FFFFFF")
                                .append("textPrimary", "#1C1917")
                                .append("textMuted", "#78716C"))
                        .append("typography", new Document("headingFont", "'Playfair Display', Georgia, serif")
                                .append("bodyFont", "'Inter', system-ui, sans-serif")
                                .append("baseScale", "100%"))
                        .append("layout", new Document("borderRadius", "12px")
                                .append("containerMaxWidth", "1280px"))
                        .append("headerLinks", List.of(
                                Map.of("label", "Shop All", "target", "catalog", "visible", true, "order", 1),
                                Map.of("label", "Heritage", "target", "about", "visible", true, "order", 2),
                                Map.of("label", "Custom Orders", "target", "custom-order", "visible", true, "order", 3),
                                Map.of("label", "Journal", "target", "journal", "visible", true, "order", 4),
                                Map.of("label", "FAQ", "target", "faq", "visible", true, "order", 5),
                                Map.of("label", "Contact", "target", "contact", "visible", true, "order", 6)
                        ))
                        .append("footer", new Document("aboutText", "Three generations of Kerala brass and bell-metal craftsmanship. Every piece is hand-cast using traditional lost-wax and sand-casting methods.")
                                .append("copyrightText", "© 2025 MRT Metal Mart. All rights reserved.")
                                .append("gstNumber", "27AAFCM1234A1Z5"))
                        .append("updatedAt", Instant.now().toString());
                mongo.save(theme, "site_theme");
            }

            if (mongo.count(new Query(), "cms_pages") == 0) {
                seedPage(mongo, "home", "Home — MRT Metal Mart", "MRT Metal Mart | Handcrafted Kerala Brass & Antiques",
                        "Explore authentic Kerala brass nilavilakku lamps, urli bowls, temple idols, and bespoke metalwork.",
                        List.of(
                                section("hero-1", "hero", 1, true, Map.of(
                                        "badge", "Kerala Brass Heritage · Est. 1962",
                                        "heading", "Sacred Craftsmanship in Pure Brass & Bell Metal",
                                        "subheading", "Hand-cast temple lamps, heirloom urlis, and consecrated idols crafted by master artisans in Mannar & Thrissur.",
                                        "ctaText", "Explore Collection",
                                        "ctaTarget", "catalog",
                                        "imageUrl", ""
                                ), Map.of("backgroundVariant", "warm", "textAlign", "left", "paddingY", "lg")),
                                section("why-1", "features", 2, true, Map.of(
                                        "badge", "The MRT Promise",
                                        "heading", "Why Choose MRT Metal Mart",
                                        "subheading", "Every piece carries our hallmark of purity, weight, and generations of artisan skill.",
                                        "items", List.of(
                                                Map.of("title", "100% Pure Kansa & Brass", "description", "Lead-free temple-grade alloys tested for resonance and lustre."),
                                                Map.of("title", "Master Artisan Cast", "description", "Traditional lost-wax and sand-casting by 3rd-generation sthapathis."),
                                                Map.of("title", "Insured Pan-India Delivery", "description", "Custom foam-crated packaging with live shipment tracking.")
                                        )
                                ), Map.of("backgroundVariant", "surface", "textAlign", "center", "paddingY", "md")),
                                section("cta-1", "cta_banner", 3, true, Map.of(
                                        "badge", "Bespoke Commissions",
                                        "heading", "Need Custom Temple Lamps or Corporate Brass Gifts?",
                                        "subheading", "Share your dimensions, engraving, or quantity requirements for a custom artisan quotation.",
                                        "ctaText", "Request Custom Quote",
                                        "ctaTarget", "custom-order",
                                        "imageUrl", ""
                                ), Map.of("backgroundVariant", "brass", "textAlign", "center", "paddingY", "md"))
                        ));

                seedPage(mongo, "about", "Our Heritage — MRT Metal Mart", "Our Heritage | MRT Metal Mart",
                        "Discover three generations of Kerala brass and bell-metal artistry since 1962.",
                        List.of(
                                section("about-hero", "story", 1, true, Map.of(
                                        "badge", "Since 1962",
                                        "heading", "Three Generations of Sacred Metalwork",
                                        "subheading", "From a modest foundry in Kerala to homes and temples worldwide.",
                                        "body", "Founded in 1962, MRT Metal Mart preserves centuries-old bell-metal (odam) and brass casting traditions. Each Nilavilakku, Urli, and Vigraha is poured, hand-finished, and inspected for enduring spiritual and aesthetic brilliance.",
                                        "imageUrl", ""
                                ), Map.of("backgroundVariant", "warm", "textAlign", "left", "paddingY", "lg"))
                        ));

                seedPage(mongo, "custom-order", "Custom Orders — MRT Metal Mart", "Bespoke Brass Commissions | MRT Metal Mart",
                        "Commission custom-sized brass lamps, temple bells, plaques, and corporate gifts.",
                        List.of(
                                section("custom-hero", "story", 1, true, Map.of(
                                        "badge", "Bespoke Foundry",
                                        "heading", "Commission Custom Brasswork",
                                        "subheading", "Tailored dimensions, temple engravings, and bulk ceremonial orders.",
                                        "body", "Submit your specifications below and our master artisans will prepare a detailed quotation with weight estimates and crafting timelines.",
                                        "imageUrl", ""
                                ), Map.of("backgroundVariant", "surface", "textAlign", "left", "paddingY", "md"))
                        ));

                seedPage(mongo, "faq", "FAQ — MRT Metal Mart", "Frequently Asked Questions | MRT Metal Mart",
                        "Answers on brass care, shipping, custom orders, and temple commissions.",
                        List.of(
                                section("faq-main", "faq_list", 1, true, Map.of(
                                        "badge", "Help Center",
                                        "heading", "Frequently Asked Questions",
                                        "subheading", "Everything you need to know about our brassware, care, and delivery.",
                                        "items", List.of(
                                                Map.of("question", "How do I clean and maintain pure brassware?", "answer", "Wipe gently with tamarind paste or mild pitambari powder, rinse with warm water, and dry immediately with a soft cotton cloth."),
                                                Map.of("question", "Do you ship across India and internationally?", "answer", "Yes, we ship pan-India with insured courier partners and handle export-grade crating for international temple orders."),
                                                Map.of("question", "Can I request custom engravings or dimensions?", "answer", "Yes! Use our Custom Order form to specify height, weight, and engraving details for a tailored quote.")
                                        )
                                ), Map.of("backgroundVariant", "warm", "textAlign", "left", "paddingY", "md"))
                        ));

                seedPage(mongo, "journal", "Heritage Journal — MRT Metal Mart", "Heritage Journal | MRT Metal Mart",
                        "Stories of Kerala bell-metal craft, temple rituals, and brass care.",
                        List.of(
                                section("journal-main", "rich_text", 1, true, Map.of(
                                        "badge", "Craft & Culture",
                                        "heading", "The MRT Heritage Journal",
                                        "subheading", "Essays on lost-wax casting, Aranmula & Mannar traditions, and mindful home rituals.",
                                        "body", "Every lamp lit at dusk connects generations. Explore how pure brass and bell metal hold warmth, resonance, and timeless design."
                                ), Map.of("backgroundVariant", "surface", "textAlign", "left", "paddingY", "md"))
                        ));

                seedPage(mongo, "contact", "Contact Us — MRT Metal Mart", "Contact MRT Metal Mart",
                        "Reach our showroom and foundry team for orders, wholesale, and temple commissions.",
                        List.of(
                                section("contact-main", "rich_text", 1, true, Map.of(
                                        "badge", "Showroom & Foundry",
                                        "heading", "Get in Touch with MRT Metal Mart",
                                        "subheading", "We're here to help with product guidance, bulk gifting, and custom temple orders.",
                                        "body", "Email: support@mrtmetalmart.in · Showroom Hours: Monday – Saturday, 9:30 AM – 7:30 PM IST."
                                ), Map.of("backgroundVariant", "warm", "textAlign", "left", "paddingY", "md"))
                        ));
            }
        };
    }

    private void add(MongoTemplate mongo, String name, long categoryId, double price, Integer originalPrice,
                     int stock, boolean featured, String badge, String occasion) {
        long id = nextSeq(mongo, "products");
        Document doc = new Document("_id", id)
                .append("id", id)
                .append("name", name)
                .append("category_id", categoryId)
                .append("sku", "MRT-" + Math.abs(name.hashCode()))
                .append("price", price)
                .append("original_price", originalPrice)
                .append("stock", stock)
                .append("status", stock > 0 ? "ACTIVE" : "OUT_OF_STOCK")
                .append("featured", featured)
                .append("badge", badge)
                .append("occasion", occasion)
                .append("rating", 0.0)
                .append("review_count", 0)
                .append("created_at", Instant.now().toString())
                .append("updated_at", Instant.now().toString());
        mongo.save(doc, "products");
    }

    private static Document section(String id, String type, int order, boolean visible,
                                    Map<String, Object> content, Map<String, Object> ui) {
        return new Document("id", id)
                .append("type", type)
                .append("order", order)
                .append("visible", visible)
                .append("content", new Document(content))
                .append("ui", new Document(ui));
    }

    private static void seedPage(MongoTemplate mongo, String slug, String title,
                                 String seoTitle, String seoDescription, List<Document> sections) {
        Document page = new Document("_id", slug)
                .append("slug", slug)
                .append("title", title)
                .append("seoTitle", seoTitle)
                .append("seoDescription", seoDescription)
                .append("status", "PUBLISHED")
                .append("sections", sections)
                .append("publishedSections", sections)
                .append("updatedAt", Instant.now().toString());
        mongo.save(page, "cms_pages");
    }

    private static long nextSeq(MongoTemplate mongo, String seqName) {
        Document counter = mongo.findAndModify(
                Query.query(Criteria.where("_id").is(seqName)),
                new Update().inc("seq", 1L),
                FindAndModifyOptions.options().returnNew(true).upsert(true),
                Document.class,
                "counters"
        );
        return counter == null ? 1L : ((Number) counter.get("seq")).longValue();
    }
}
