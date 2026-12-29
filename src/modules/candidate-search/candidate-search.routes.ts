// DEV-19 | candidate-search | routes
import { Router } from "express";

import {
    searchRequisitionCandidates,
    searchTalentPool,
} from "./candidate-search.controller";

const router = Router();

router.post("/requisition", searchRequisitionCandidates);

router.post("/talent-pool", searchTalentPool);

export default router;
