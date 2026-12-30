import { Router } from "express";
import authRoutes from "../modules/auth/auth.routes";
import jobsRoutes, { publicJobsRouter } from "../modules/jobs/jobs.routes";
import recruitmentRequestsRoutes from "../modules/recruitment-requests/recruitment-requests.routes";
import usersRoutes from "../modules/users/users.routes";
import {
  companiesRouter,
  publicCompaniesRouter,
} from "../modules/companies/companies.routes";
import { dev05SwaggerRouter } from "../modules/companies/companies.swagger";
import { administrationRouter } from "../modules/administration/administration.routes";
import skillTaxonomyRoutes from "../modules/skill-taxonomy/skill-taxonomy.routes";

const router = Router();

router.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "recruitiq-backend" });
});

// DEV-04: Auth & Users APIs
router.use("/auth", authRoutes);
router.use("/users", usersRoutes);

// DEV-11 / DEV-13: Jobs & Recruitment Requests APIs
router.use("/public/jobs", publicJobsRouter);
router.use("/jobs", jobsRoutes);
router.use("/recruitment-requests", recruitmentRequestsRoutes);

// DEV-10: Skill Taxonomy APIs
router.use("/skills", skillTaxonomyRoutes);

// DEV-05: Company Registration, Profile & Branding APIs
router.use("/companies", companiesRouter);
router.use("/public/companies", publicCompaniesRouter);

// DEV-05: Super Admin Platform Administration APIs
router.use("/admin", administrationRouter);

// DEV-05: Swagger / OpenAPI Documentation (/api/docs & /api/docs/json)
router.use("/docs", dev05SwaggerRouter);

export default router;