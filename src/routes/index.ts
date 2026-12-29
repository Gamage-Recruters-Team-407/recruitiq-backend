import { Router } from "express";
import recruitmentRequestsRoutes from "../modules/recruitment-requests/recruitment-requests.routes";
import {
  companiesRouter,
  publicCompaniesRouter,
} from "../modules/companies/companies.routes";
import { dev05SwaggerRouter } from "../modules/companies/companies.swagger";
import { administrationRouter } from "../modules/administration/administration.routes";

const router = Router();

router.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "recruitiq-backend" });
});

// DEV-11: Recruitment Requests APIs
router.use("/recruitment-requests", recruitmentRequestsRoutes);

// DEV-05: Company Registration, Profile & Branding APIs
router.use("/companies", companiesRouter);
router.use("/public/companies", publicCompaniesRouter);

// DEV-05: Super Admin Platform Administration APIs
router.use("/admin", administrationRouter);

// DEV-05: Swagger / OpenAPI Documentation (/api/docs & /api/docs/json)
router.use("/docs", dev05SwaggerRouter);

export default router;
