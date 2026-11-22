import { Elysia, t } from "elysia";
import { jwt } from "@elysiajs/jwt";
import { getJwtSecret } from "../../../../utils/jwtSecret";
import { ReportsAuthorizedService, type ReportType } from "./reports.authorized.service";

const service = new ReportsAuthorizedService();
const reportType = t.Union([
  t.Literal("overview"), t.Literal("graduation"), t.Literal("employment"),
  t.Literal("roster"), t.Literal("company"), t.Literal("history"),
]);
const filtersSchema = t.Object({
  fromYear: t.Optional(t.Numeric()),
  toYear: t.Optional(t.Numeric()),
  department: t.Optional(t.String({ maxLength: 150 })),
  sector: t.Optional(t.Union([
    t.Literal("PRIVATE"), t.Literal("GOVERNMENT"),
    t.Literal("STATE_ENTERPRISE"), t.Literal("SELF_EMPLOYED"),
  ])),
  search: t.Optional(t.String({ maxLength: 100 })),
  page: t.Optional(t.Numeric()),
  pageSize: t.Optional(t.Numeric()),
});

const exportQuerySchema = t.Object({
  report: reportType,
  fromYear: t.Optional(t.Numeric()),
  toYear: t.Optional(t.Numeric()),
  department: t.Optional(t.String({ maxLength: 150 })),
  sector: t.Optional(t.Union([
    t.Literal("PRIVATE"), t.Literal("GOVERNMENT"),
    t.Literal("STATE_ENTERPRISE"), t.Literal("SELF_EMPLOYED"),
  ])),
  search: t.Optional(t.String({ maxLength: 100 })),
});

export const reportsAuthorizedController = new Elysia()
  .use(jwt({ name: "jwt", secret: getJwtSecret() }))
  .group("/api/v1/reports/authorized", (app) => {
    app.get("/export/xlsx", async ({ query, jwt, set, headers }) => {
      const result = await service.exportXlsx(query.report as ReportType, query, jwt, set, headers);
      if (!result) return { message: "ไม่มีสิทธิ์เข้าถึงรายงานนี้" };
      return new Response(result.bytes, {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${result.filename}"`,
          "Cache-Control": "no-store",
        },
      });
    }, {
      query: exportQuerySchema,
    });
    app.get("/:report", async ({ params, query, jwt, set, headers }) => {
      set.headers["Cache-Control"] = "no-store, private";
      return service.getReport(params.report as ReportType, query, jwt, set, headers);
    }, {
      params: t.Object({ report: reportType }), query: filtersSchema,
    });
    return app;
  });
