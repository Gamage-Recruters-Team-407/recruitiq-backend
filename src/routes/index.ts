import { Router } from "express";
import {
  companiesRouter,
  publicCompaniesRouter,
} from "../modules/companies/companies.routes";
import { administrationRouter } from "../modules/administration/administration.routes";

const router = Router();

router.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "recruitiq-backend" });
});

// DEV-05: Company Registration & Profile APIs
router.use("/companies", companiesRouter);
router.use("/public/companies", publicCompaniesRouter);

// DEV-05: Super Admin Platform Administration APIs
router.use("/admin", administrationRouter);

export default router;
