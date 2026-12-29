import { Router } from "express";
import recruitmentRequestsRoutes from "../modules/recruitment-requests/recruitment-requests.routes";
import {
  companiesRouter,
  publicCompaniesRouter,
} from "../modules/companies/companies.routes";
import { administrationRouter } from "../modules/administration/administration.routes";

const router = Router();

router.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "recruitiq-backend" });
});

// DEV-11: Recruitment Requests APIs
router.use("/recruitment-requests", recruitmentRequestsRoutes);

// DEV-05: Company Registration & Profile APIs
router.use("/companies", companiesRouter);
router.use("/public/companies", publicCompaniesRouter);

// DEV-05: Super Admin Platform Administration APIs
router.use("/admin", administrationRouter);

export default router;
