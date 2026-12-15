import { Elysia, t } from "elysia";
import { jwt } from "@elysiajs/jwt";
import { getJwtSecret } from "../../../../utils/jwtSecret";
import { requireAuth } from "../../shared/auth.helper";
import { studentsGuestService } from "./students.guest.service";

const service = new studentsGuestService();

export const studentsGuestController = new Elysia()
  .use(
    jwt({
      name: "jwt",
      secret: getJwtSecret(),
    })
  )
  .group("/api/v1/students/guest", (app) => {
    app.get("/getallyear", async ({ jwt, set, headers }) => {
      const user = await requireAuth(jwt, set, headers);
      if (!user) return { message: "กรุณาเข้าสู่ระบบเพื่อดูข้อมูลนักศึกษา", data: { years: [] } };
      return service.getAllYear();
    });

    app.get("/getall", async ({ jwt, set, headers }) => {
      const user = await requireAuth(jwt, set, headers);
      if (!user) return { message: "กรุณาเข้าสู่ระบบเพื่อดูข้อมูลนักศึกษา", data: { groups: [] } };
      return service.getAllStudentsGrouped();
    });

    app.get("/getstudentbyyear", async ({ query, jwt, set, headers }) => {
      const user = await requireAuth(jwt, set, headers);
      if (!user) {
        return {
          message: "กรุณาเข้าสู่ระบบเพื่อดูข้อมูลนักศึกษา",
          data: { gradYear: Number(query.year), count: 0, students: [], nextSkip: 0, hasMore: false },
        };
      }
      return service.getStudentByYear(
        parseInt(query.year),
        query.search ?? "",
        parseInt(query.skip ?? "") || 0,
        parseInt(query.take ?? "") || 10
      );
    }, {
      query: t.Object({
        year: t.String(),
        search: t.Optional(t.String()),
        skip: t.Optional(t.String()),
        take: t.Optional(t.String()),
      }),
    });

    return app;
  });
