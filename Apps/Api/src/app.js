// The Express app, without listening: server.js runs it locally, and a serverless host can import it.
import express from "express";
import { pool } from "./db.js";
import { requireStaff } from "./lib/auth.js";
import { errorHandler } from "./lib/errors.js";
import accountRoutes from "./routes/account.js";
import accountExtraRoutes from "./routes/account-extra.js";
import authRoutes from "./routes/auth.js";
import careRoutes from "./routes/care.js";
import catalogRoutes from "./routes/catalog.js";
import controlRoutes from "./routes/control.js";
import adminManageRoutes from "./routes/admin-manage.js";
import orderRoutes from "./routes/orders.js";
import paymentRoutes from "./routes/payments.js";
import prescriptionOcrRoutes from "./routes/prescription-ocr.js";
import { adminRequests, shopRequests } from "./routes/service-requests.js";
import shopRoutes from "./routes/shop.js";
import stylistRoutes from "./routes/stylist.js";
import webhookRoutes from "./routes/webhooks.js";
import { accountAppointments, shopAppointments } from "./routes/appointments.js";
import { adminInbox, shopContact } from "./routes/contact.js";
import { adminContent, shopContent } from "./routes/content.js";
import liveEditRoutes from "./routes/live-edit.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  // routes that take a photo or file read their own larger body (routes/stylist.js, routes/prescription-ocr.js, lib/content-media.js)
  const json = express.json({ limit: "200kb" });
  app.use((req, res, next) => (/^\/(shop\/(stylist|prescription-ocr|media)|admin\/content\/media)(\/|$)/.test(req.path) ? next() : json(req, res, next)));

  // CORS: only the configured origins may call with cookies.
  const origins = new Set((process.env.CORS_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean));
  app.use((req, res, next) => {
    const origin = req.get("Origin");
    if (origin && origins.has(origin)) {
      res.set("Access-Control-Allow-Origin", origin);
      res.set("Access-Control-Allow-Credentials", "true");
      res.set("Vary", "Origin");
      if (req.method === "OPTIONS") {
        res.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE");
        res.set("Access-Control-Allow-Headers", "Content-Type, Accept, X-CSRF-Token, Idempotency-Key, X-File-Name, X-Edit-Token");
        res.set("Access-Control-Max-Age", "600");
        return res.status(204).end();
      }
    }
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Cache-Control", res.get("Cache-Control") ?? "no-store");
    next();
  });

  app.get("/health", async (_req, res) => {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  });

  // admin: auth routes first (login is public), then everything behind a staff session
  app.use("/admin", authRoutes);
  app.use("/admin/inbox", requireStaff, adminInbox); // website inbox: contact form + job applications
  app.use("/admin/content", requireStaff, adminContent); // website content: banner, home page, lists, policies, articles
  // adminRequests: warranty / exchange / return requests (/admin/requests) and VAT invoice requests (/admin/invoices)
  app.use("/admin", requireStaff, orderRoutes, careRoutes, catalogRoutes, controlRoutes, adminManageRoutes, adminRequests);
  app.use("/shop/account/appointments", accountAppointments); // the customer's own bookings (requireCustomer inside)
  app.use("/shop/account/requests", shopRequests); // warranty / exchange / return requests of the signed-in customer
  // before accountRoutes: its password reset is public; the other routes carry requireCustomer one by one
  app.use("/shop/account", accountExtraRoutes); // reset password, notifications, vouchers, warranty, debts, invoices, sessions, points, data rights
  app.use("/shop/account", accountRoutes); // customer accounts: own sessions, never staff ones
  app.use("/shop/payments", paymentRoutes); // VNPay: create, IPN, return / verify
  app.use("/shop/stylist", stylistRoutes); // AI Stylist (Gemini, with fallback rules)
  app.use("/shop/prescription-ocr", prescriptionOcrRoutes); // prescription photo -> numbers (Gemini vision)
  app.use("/shop/appointments", shopAppointments); // website bookings: free slots + book
  app.use("/shop", shopContent); // published content, articles, uploaded pictures
  app.use("/shop", liveEditRoutes); // text and picture changes made on the website itself
  app.use("/shop", shopContact); // contact form + job applications
  app.use("/shop", shopRoutes);
  app.use("/webhooks", webhookRoutes);

  app.use((req, res) => res.status(404).json({ code: "NOT_FOUND", message: `Không có đường dẫn ${req.method} ${req.path}` }));
  app.use(errorHandler);
  return app;
}
