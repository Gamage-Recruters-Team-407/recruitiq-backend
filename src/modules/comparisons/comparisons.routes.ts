// DEV-19 | comparisons | routes
import { Router } from "express";

import {
    createComparison,
    getComparison,
    updateComparisonSharing,
    deleteComparison,
} from "./comparisons.controller";

const router = Router();

router.post("/", createComparison);

router.get("/:comparisonId", getComparison);

router.patch("/:comparisonId/sharing", updateComparisonSharing);

router.delete("/:comparisonId", deleteComparison);

export default router;
