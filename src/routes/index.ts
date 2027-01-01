import { Router } from "express";
import cvManagementRoutes from "../modules/cv-management/cv-management.routes";
import aiGovernanceRoutes from "../modules/ai-governance/ai-governance.routes";
import authRoutes from "../modules/auth/auth.routes";
import departmentsRoutes from "../modules/departments/departments.routes";
import evaluationsRoutes from "../modules/evaluations/evaluations.routes";
import skillGapRoutes from "../modules/skill-gap/skill-gap.routes";
import jobsRoutes, { publicJobsRouter } from "../modules/jobs/jobs.routes";
import policiesRoutes from "../modules/policies/policies.routes";
import recruitmentRequestsRoutes from "../modules/recruitment-requests/recruitment-requests.routes";
import teamMembersRoutes from "../modules/team-members/team-members.routes";
import usersRoutes from "../modules/users/users.routes";
import messagingRoutes from "../modules/messaging/messaging.routes";
import notificationsRoutes from "../modules/notifications/notifications.routes";
import scorecardsRoutes from "../modules/scorecards/scorecards.routes";
import {
  companiesRouter,
  publicCompaniesRouter,
} from "../modules/companies/companies.routes";
import { dev05SwaggerRouter } from "../modules/companies/companies.swagger";
import { administrationRouter } from "../modules/administration/administration.routes";
import skillTaxonomyRoutes, { skillProposalsRouter } from "../modules/skill-taxonomy/skill-taxonomy.routes";

const router = Router();

router.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "recruitiq-backend" });
});

// DEV-04: Auth & Users APIs
router.use("/auth", authRoutes);
router.use("/users", usersRoutes);

// DEV-05: Company Registration, Profile & Branding APIs
router.use("/companies", companiesRouter);
router.use("/public/companies", publicCompaniesRouter);

// DEV-05: Super Admin Platform Administration APIs
router.use("/admin", administrationRouter);

// DEV-05: Swagger / OpenAPI Documentation
router.use("/docs", dev05SwaggerRouter);

// DEV-06: Organization, HR Team Management, Policies & AI Governance APIs
router.use("/departments", departmentsRoutes);
router.use("/team-members", teamMembersRoutes);
router.use("/policies", policiesRoutes);
router.use("/ai-governance", aiGovernanceRoutes);

// DEV-08: CV Upload, Verification & Document Management APIs
router.use("/cv", cvManagementRoutes);

// DEV-10: Skill Taxonomy APIs (must stay above the DEV-22 routers)
router.use("/skills", skillTaxonomyRoutes);
router.use("/skill-proposals", skillProposalsRouter);

// DEV-11 / DEV-13: Public Jobs APIs
router.use("/public/jobs", publicJobsRouter);

// DEV-16: AI Candidate Ranking & Evaluations APIs (mounted before DEV-11 /jobs so /jobs/:id/rankings* uses DEV-04 JWT auth, and before DEV-22 root-mounted routers)
router.use(evaluationsRoutes);

// DEV-17: Skill-gap reports and private pre-application checks
router.use(skillGapRoutes);

// DEV-11 / DEV-13: Jobs & Recruitment Requests APIs
router.use("/jobs", jobsRoutes);
router.use("/recruitment-requests", recruitmentRequestsRoutes);

// DEV-21: Interview Scorecards & AI Interview Questions
router.use(scorecardsRoutes);

// DEV-22: Messaging & Notification Delivery
router.use(messagingRoutes);
router.use(notificationsRoutes);

export default router;