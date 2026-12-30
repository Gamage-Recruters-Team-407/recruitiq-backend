// DEV-19 | candidate-search | controller

import { Request, Response } from "express";

import {
  requisitionCandidateSearchSchema,
  talentPoolSearchSchema,
} from "./candidate-search.validation";

export const searchRequisitionCandidates = (
  req: Request,
  res: Response,
): void => {
  const validation = requisitionCandidateSearchSchema.safeParse(req.body);

  if (!validation.success) {
    res.status(400).json({
      success: false,
      message: "Invalid candidate search request.",
      errors: validation.error.issues,
    });
    return;
  }

  res.status(501).json({
    success: false,
    message: "Candidate search is not implemented yet.",
  });
};

export const searchTalentPool = (
  req: Request,
  res: Response,
): void => {
  const validation = talentPoolSearchSchema.safeParse(req.body);

  if (!validation.success) {
    res.status(400).json({
      success: false,
      message: "Invalid talent pool search request.",
      errors: validation.error.issues,
    });
    return;
  }

  res.status(501).json({
    success: false,
    message: "Talent pool search is not implemented yet.",
  });
};

