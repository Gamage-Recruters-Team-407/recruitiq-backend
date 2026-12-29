// DEV-05 | companies | swagger (OpenAPI 3.0 Spec & UI Router)
import { Router } from "express";
import swaggerUi from "swagger-ui-express";

export const dev05OpenApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "RecruitIQ API — DEV-05 (Companies & Platform Administration)",
    version: "1.0.0",
    description:
      "API documentation for DEV-05: Corporate Tenant Registration, Company Profile & Employer Branding Management, Public Company Info, and Super Admin Platform Administration.",
  },
  servers: [
    {
      url: "http://127.0.0.1:5000",
      description: "Local Development Server",
    },
  ],
  tags: [
    { name: "Companies", description: "Corporate tenant registration, profile & branding" },
    { name: "Public Companies", description: "Public company profile API (DEV-03)" },
    { name: "Super Admin - Companies", description: "Company verification & account status" },
    { name: "Super Admin - Users", description: "Global platform user administration" },
    { name: "Super Admin - Platform Config", description: "Global usage limits & settings" },
  ],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
      },
      DevUserId: {
        type: "apiKey",
        in: "header",
        name: "x-dev-user-id",
      },
      DevUserRole: {
        type: "apiKey",
        in: "header",
        name: "x-dev-user-role",
      },
      DevTenantId: {
        type: "apiKey",
        in: "header",
        name: "x-dev-tenant-id",
      },
    },
    schemas: {
      RegisterCompanyRequest: {
        type: "object",
        required: [
          "legalName",
          "registrationNumber",
          "businessEmail",
          "industry",
          "companySize",
        ],
        properties: {
          legalName: { type: "string", example: "TechNova Solutions Pvt Ltd" },
          displayName: { type: "string", example: "TechNova" },
          registrationNumber: { type: "string", example: "PV-908123" },
          businessEmail: { type: "string", format: "email", example: "hr@technova.lk" },
          domain: { type: "string", example: "technova.lk" },
          industry: { type: "string", example: "Information Technology" },
          companySize: {
            type: "string",
            enum: ["1-10", "11-50", "51-200", "201-500", "501-1000", "1000+"],
            example: "51-200",
          },
          website: { type: "string", format: "uri", example: "https://technova.lk" },
          tagline: { type: "string", example: "Building AI-powered enterprise software" },
          description: { type: "string" },
          location: {
            type: "object",
            properties: {
              address: { type: "string" },
              city: { type: "string", example: "Colombo" },
              country: { type: "string", example: "Sri Lanka" },
            },
          },
        },
      },
      UpdateCompanyProfileRequest: {
        type: "object",
        properties: {
          displayName: { type: "string" },
          tagline: { type: "string", maxLength: 160 },
          description: { type: "string", maxLength: 3000 },
          industry: { type: "string" },
          companySize: {
            type: "string",
            enum: ["1-10", "11-50", "51-200", "201-500", "501-1000", "1000+"],
          },
          website: { type: "string" },
          brandColor: { type: "string", example: "#2563EB" },
          onboardingCompleted: { type: "boolean" },
          isPublic: { type: "boolean" },
        },
      },
      VerifyCompanyRequest: {
        type: "object",
        required: ["verificationStatus"],
        properties: {
          verificationStatus: { type: "string", enum: ["APPROVED", "REJECTED"] },
          rejectionReason: {
            type: "string",
            example: "Registration document number could not be verified",
          },
        },
      },
      UpdateCompanyStatusRequest: {
        type: "object",
        required: ["accountStatus"],
        properties: {
          accountStatus: {
            type: "string",
            enum: ["ACTIVE", "SUSPENDED", "DEACTIVATED"],
          },
          statusReason: { type: "string", example: "Policy violation review" },
        },
      },
      UpdateUserStatusRequest: {
        type: "object",
        required: ["status"],
        properties: {
          status: { type: "string", enum: ["ACTIVE", "SUSPENDED", "DEACTIVATED"] },
          reason: { type: "string", example: "Suspicious activity detected" },
        },
      },
      UpdatePlatformConfigRequest: {
        type: "object",
        properties: {
          maxJobPostsPerCompany: { type: "integer", example: 50 },
          maxCvFileSizeMB: { type: "integer", example: 10 },
          maxBulkCvUploadCount: { type: "integer", example: 100 },
          allowedCvFileTypes: {
            type: "array",
            items: { type: "string", enum: ["pdf", "docx", "doc"] },
            example: ["pdf", "docx"],
          },
          requireCompanyVerification: { type: "boolean", example: true },
          maintenanceMode: { type: "boolean", example: false },
        },
      },
    },
  },
  paths: {
    "/api/companies": {
      post: {
        tags: ["Companies"],
        summary: "Register a new corporate tenant",
        security: [{ BearerAuth: [] }, { DevUserId: [], DevUserRole: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/RegisterCompanyRequest" },
            },
          },
        },
        responses: {
          "201": { description: "Company registered and pending verification" },
          "400": { description: "Validation failed" },
          "409": { description: "Duplicate company legal name, reg number, or email" },
        },
      },
    },
    "/api/companies/{id}": {
      get: {
        tags: ["Companies"],
        summary: "Get company tenant & profile details (tenant-isolated)",
        security: [
          { BearerAuth: [] },
          { DevUserId: [], DevUserRole: [], DevTenantId: [] },
        ],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Company details returned" },
          "403": { description: "Cross-tenant access denied" },
          "404": { description: "Company not found" },
        },
      },
      patch: {
        tags: ["Companies"],
        summary: "Update company profile & onboarding information",
        security: [
          { BearerAuth: [] },
          { DevUserId: [], DevUserRole: [], DevTenantId: [] },
        ],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/UpdateCompanyProfileRequest" },
            },
          },
        },
        responses: {
          "200": { description: "Company profile updated" },
          "400": { description: "Validation failed" },
          "403": { description: "Cross-tenant or inactive account error" },
        },
      },
    },
    "/api/companies/{id}/logo": {
      post: {
        tags: ["Companies"],
        summary: "Upload company logo image (PNG/JPG/WebP, max 2MB)",
        security: [
          { BearerAuth: [] },
          { DevUserId: [], DevUserRole: [], DevTenantId: [] },
        ],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["file"],
                properties: { file: { type: "string", format: "binary" } },
              },
            },
          },
        },
        responses: {
          "200": { description: "Logo uploaded successfully" },
          "400": { description: "Invalid file type or size limit exceeded" },
        },
      },
    },
    "/api/companies/{id}/banner": {
      post: {
        tags: ["Companies"],
        summary: "Upload company branding banner (PNG/JPG/WebP, max 5MB)",
        security: [
          { BearerAuth: [] },
          { DevUserId: [], DevUserRole: [], DevTenantId: [] },
        ],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["file"],
                properties: { file: { type: "string", format: "binary" } },
              },
            },
          },
        },
        responses: {
          "200": { description: "Banner uploaded successfully" },
          "400": { description: "Invalid file type or size limit exceeded" },
        },
      },
    },
    "/api/public/companies/{id}": {
      get: {
        tags: ["Public Companies"],
        summary: "Get approved public company profile (consumed by DEV-03)",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Public company profile returned" },
          "404": { description: "Company not found or not publicly visible" },
        },
      },
    },
    "/api/admin/companies": {
      get: {
        tags: ["Super Admin - Companies"],
        summary: "List all registered companies with search, filters, and pagination",
        security: [{ BearerAuth: [] }, { DevUserId: [], DevUserRole: [] }],
        parameters: [
          { name: "q", in: "query", schema: { type: "string" } },
          {
            name: "verificationStatus",
            in: "query",
            schema: { type: "string", enum: ["PENDING", "APPROVED", "REJECTED"] },
          },
          {
            name: "accountStatus",
            in: "query",
            schema: { type: "string", enum: ["ACTIVE", "SUSPENDED", "DEACTIVATED"] },
          },
          { name: "page", in: "query", schema: { type: "integer", default: 1 } },
          { name: "limit", in: "query", schema: { type: "integer", default: 20 } },
        ],
        responses: {
          "200": { description: "Paginated company list" },
          "403": { description: "Super Admin privileges required" },
        },
      },
    },
    "/api/admin/companies/{id}/verification": {
      patch: {
        tags: ["Super Admin - Companies"],
        summary: "Approve or reject a company verification request",
        security: [{ BearerAuth: [] }, { DevUserId: [], DevUserRole: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/VerifyCompanyRequest" },
            },
          },
        },
        responses: {
          "200": { description: "Verification status updated" },
          "400": { description: "Validation failed" },
          "404": { description: "Company not found" },
        },
      },
    },
    "/api/admin/companies/{id}/status": {
      patch: {
        tags: ["Super Admin - Companies"],
        summary: "Activate, suspend, or deactivate a company tenant",
        security: [{ BearerAuth: [] }, { DevUserId: [], DevUserRole: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/UpdateCompanyStatusRequest" },
            },
          },
        },
        responses: {
          "200": { description: "Company account status updated" },
          "400": { description: "Validation failed" },
          "404": { description: "Company not found" },
        },
      },
    },
    "/api/admin/users": {
      get: {
        tags: ["Super Admin - Users"],
        summary: "List all platform user accounts",
        security: [{ BearerAuth: [] }, { DevUserId: [], DevUserRole: [] }],
        parameters: [
          { name: "q", in: "query", schema: { type: "string" } },
          { name: "role", in: "query", schema: { type: "string" } },
          {
            name: "status",
            in: "query",
            schema: { type: "string", enum: ["ACTIVE", "SUSPENDED", "DEACTIVATED"] },
          },
          { name: "page", in: "query", schema: { type: "integer", default: 1 } },
          { name: "limit", in: "query", schema: { type: "integer", default: 20 } },
        ],
        responses: {
          "200": { description: "Paginated platform user list" },
        },
      },
    },
    "/api/admin/users/{id}/status": {
      patch: {
        tags: ["Super Admin - Users"],
        summary: "Activate, suspend, or deactivate a platform user",
        security: [{ BearerAuth: [] }, { DevUserId: [], DevUserRole: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/UpdateUserStatusRequest" },
            },
          },
        },
        responses: {
          "200": { description: "User status updated" },
          "400": { description: "Invalid status or self-suspension blocked" },
          "404": { description: "User not found" },
        },
      },
    },
    "/api/admin/platform-config": {
      get: {
        tags: ["Super Admin - Platform Config"],
        summary: "Retrieve global platform configuration and usage limits",
        security: [{ BearerAuth: [] }, { DevUserId: [], DevUserRole: [] }],
        responses: {
          "200": { description: "Platform configuration returned" },
        },
      },
      patch: {
        tags: ["Super Admin - Platform Config"],
        summary: "Update global platform configuration and usage limits",
        security: [{ BearerAuth: [] }, { DevUserId: [], DevUserRole: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/UpdatePlatformConfigRequest" },
            },
          },
        },
        responses: {
          "200": { description: "Platform configuration updated" },
          "400": { description: "Validation failed" },
        },
      },
    },
  },
};

export const dev05SwaggerRouter = Router();

dev05SwaggerRouter.get("/json", (_req, res) => {
  res.json(dev05OpenApiSpec);
});

dev05SwaggerRouter.use("/", swaggerUi.serve, swaggerUi.setup(dev05OpenApiSpec));
