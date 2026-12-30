// DEV-19 | comparisons | controller
import { Request, Response } from "express";

import {
    createComparisonSchema,
    updateComparisonSharingSchema,
    comparisonIdParamSchema,
} from "./comparisons.validation";

/*Database and business login integration will be added later*/

export const createComparison = (req: Request, res: Response): void => {
    const validation = createComparisonSchema.safeParse(req.body);

    if(!validation.success) {
        res.status(400).json({
            success: false,
            message: "Invalid comparison data",
            errors: validation.error.issues,
        });
        return;
    }

    res.status(501).json({
        success: false,
        message: "Comparison creation is not implemented yet",  
    });
};

export const getComparison = (req: Request, res: Response): void => {
    const validation = comparisonIdParamSchema.safeParse(req.params);

    if(!validation.success) {
        res.status(400).json({
            success: false,
            message: "Invalid comparison ID",
            errors: validation.error.issues,
        });
        return;
    }

    res.status(501).json({
        success: false,
        message: "Fetching comparison is not implemented yet",
    });
};

export const updateComparisonSharing = (
    req: Request,
    res: Response,
): void => {
    const validation = comparisonIdParamSchema.safeParse(req.params);

    if(!validation.success) {
        res.status(400).json({
            success: false,
            message: "Invalid comparison ID",
            errors: validation.error.issues,
        });
        return;
    }

    const bodyValidation = updateComparisonSharingSchema.safeParse(req.body); 

    if(!bodyValidation.success) {
        res.status(400).json({
            success:false,
            message: "Invalid sharing data",
            error: bodyValidation.error.issues,
        });
        return;
    }

    res.status(501).json({
    success: false,
    message: "Updating comparison sharing is not implemented yet.",
  });
};

export const deleteComparison = (req: Request, res: Response): void => {
  const validation = comparisonIdParamSchema.safeParse(req.params);

  if (!validation.success) {
    res.status(400).json({
      success: false,
      message: "Invalid comparison ID.",
      errors: validation.error.issues,
    });
    return;
  }

  res.status(501).json({
    success: false,
    message: "Deleting comparison is not implemented yet.",
  });
};
