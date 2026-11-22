import type { Context } from "elysia";
import ExcelJS from "exceljs";
import { prisma } from "../../../../lib/prisma";

export type ReportType = "overview" | "graduation" | "employment" | "roster" | "company" | "history";
export type ReportFilters = {
  fromYear?: number;
  toYear?: number;
  department?: string;
  sector?: "PRIVATE" | "GOVERNMENT" | "STATE_ENTERPRISE" | "SELF_EMPLOYED";
  search?: string;
  page?: number;
  pageSize?: number;
};

type ReportRow = Record<string, string | number | boolean | null>;

const SECTOR_LABEL: Record<string, string> = {
  PRIVATE: "ภาคเอกชน",
  GOVERNMENT: "ภาครัฐ",
  STATE_ENTERPRISE: "รัฐวิสาหกิจ",
  SELF_EMPLOYED: "ผู้ประกอบการ",
};

const REPORT_KEYS: Record<ReportType, string[]> = {
  overview: ["year", "graduates", "onTime", "late", "employed", "employmentUnknown", "coopEmployed"],
  graduation: ["studentCode", "firstNameTh", "lastNameTh", "department", "entryYear", "gradYear", "graduationStatus"],
  employment: ["studentCode", "firstNameTh", "lastNameTh", "department", "entryYear", "gradYear", "jobField", "companyName", "jobStartYear", "employmentSector", "continuedFromCoop", "employmentStatus"],
  roster: ["studentCode", "firstNameTh", "lastNameTh", "department", "entryYear", "gradYear"],
  company: ["companyName", "graduateCount", "privateCount", "governmentCount", "stateEnterpriseCount", "selfEmployedCount", "sectorUnknownCount"],
  history: ["studentCode", "firstNameTh", "lastNameTh", "department", "gradYear", "jobTitle", "companyName", "startYear", "endYear", "description"],
};

const COLUMN_LABELS: Record<string, string> = {
  year: "ปีที่สำเร็จการศึกษา",
  graduates: "จำนวนผู้สำเร็จการศึกษา",
  onTime: "จบตรงเวลา",
  late: "จบล่าช้า",
  employed: "มีข้อมูลการทำงาน",
  employmentUnknown: "ไม่พบข้อมูลการทำงาน",
  coopEmployed: "ทำงานต่อจากสหกิจ",
  studentCode: "รหัสนักศึกษา",
  firstNameTh: "ชื่อ",
  lastNameTh: "นามสกุล",
  department: "สาขา/ภาควิชา",
  entryYear: "ปีที่เข้าศึกษา",
  gradYear: "ปีที่สำเร็จการศึกษา",
  graduationStatus: "สถานะการจบ",
  jobField: "ตำแหน่ง/สายงาน",
  companyName: "บริษัท/หน่วยงาน",
  jobStartYear: "ปีเริ่มทำงาน",
  employmentSector: "ภาคการทำงาน",
  employmentStatus: "สถานะข้อมูลการทำงาน",
  continuedFromCoop: "ทำงานต่อจากสหกิจ",
  graduateCount: "จำนวนบัณฑิต",
  privateCount: "ภาคเอกชน",
  governmentCount: "ภาครัฐ",
  stateEnterpriseCount: "รัฐวิสาหกิจ",
  selfEmployedCount: "ผู้ประกอบการ",
  sectorUnknownCount: "ไม่ระบุภาค",
  jobTitle: "ตำแหน่งงาน",
  startYear: "ปีเริ่มงาน",
  endYear: "ปีสิ้นสุดงาน",
  description: "รายละเอียด",
};

export class ReportsAuthorizedService {
  private async authorize(jwt: any, set: Context["set"], headers: Context["headers"]) {
    const auth = headers.authorization;
    if (!auth?.startsWith("Bearer ")) {
      set.status = 401;
      return false;
    }
    const token = auth.slice(7).trim();
    if (!token) {
      set.status = 401;
      return false;
    }
    try {
      const decoded = await jwt.verify(token) as { id?: number } | false;
      if (!decoded || typeof decoded !== "object" || !decoded.id) {
        set.status = 401;
        return false;
      }
      const [revoked, user] = await Promise.all([
        prisma.jwtBlacklist.findUnique({ where: { token }, select: { id: true } }),
        prisma.user.findUnique({ where: { id: Number(decoded.id) }, select: { id: true, role: true } }),
      ]);
      if (revoked || !user) {
        set.status = 401;
        return false;
      }
      if (user.role !== "ADMIN" && user.role !== "OWNER") {
        set.status = 403;
        return false;
      }
      return true;
    } catch (error) {
      console.error("Reports authorization failed:", error);
      set.status = 401;
      return false;
    }
  }

  private buildWhere(filters: ReportFilters) {
    const search = filters.search?.trim();
    return {
      gradYear: {
        not: null,
        ...(Number.isInteger(filters.fromYear) ? { gte: filters.fromYear } : {}),
        ...(Number.isInteger(filters.toYear) ? { lte: filters.toYear } : {}),
      },
      ...(filters.department?.trim() ? { department: { contains: filters.department.trim(), mode: "insensitive" as const } } : {}),
      ...(filters.sector ? { employment_sector: filters.sector } : {}),
      ...(search ? {
        OR: [
          { studentCode: { contains: search, mode: "insensitive" as const } },
          { firstNameTh: { contains: search, mode: "insensitive" as const } },
          { lastNameTh: { contains: search, mode: "insensitive" as const } },
          { companyName: { contains: search, mode: "insensitive" as const } },
          { jobField: { contains: search, mode: "insensitive" as const } },
        ],
      } : {}),
    };
  }

  private hasEmploymentEvidence(profile: {
    companyName: string | null;
    jobStartYear: number | null;
    employment_sector: string | null;
    jobField: string | null;
    continued_from_coop?: boolean;
  }) {
    return Boolean(
      profile.companyName?.trim() ||
      profile.jobStartYear !== null ||
      profile.employment_sector ||
      (profile.jobField?.trim() && profile.jobField.trim() !== "ไม่ระบุ") ||
      profile.continued_from_coop
    );
  }

  private async buildRows(report: ReportType, filters: ReportFilters): Promise<{ rows: ReportRow[]; summary?: ReportRow }> {
    const where = this.buildWhere(filters);

    if (report === "overview") {
      const profiles = await prisma.studentProfile.findMany({
        where,
        select: {
          gradYear: true, entryYear: true, continued_from_coop: true,
          companyName: true, jobStartYear: true, employment_sector: true, jobField: true,
        },
        orderBy: { gradYear: "asc" },
      });
      const map = new Map<number, ReportRow>();
      for (const p of profiles) {
        if (p.gradYear === null) continue;
        const row = map.get(p.gradYear) ?? {
          year: p.gradYear, graduates: 0, onTime: 0, late: 0,
          employed: 0, employmentUnknown: 0, coopEmployed: 0,
        };
        row.graduates = Number(row.graduates) + 1;
        if (p.gradYear <= p.entryYear + 3) row.onTime = Number(row.onTime) + 1;
        else row.late = Number(row.late) + 1;
        if (this.hasEmploymentEvidence(p)) row.employed = Number(row.employed) + 1;
        else row.employmentUnknown = Number(row.employmentUnknown) + 1;
        if (p.continued_from_coop) row.coopEmployed = Number(row.coopEmployed) + 1;
        map.set(p.gradYear, row);
      }
      const rows = [...map.values()];
      const summary = rows.reduce<ReportRow>((acc, row) => {
        for (const key of ["graduates", "onTime", "late", "employed", "employmentUnknown", "coopEmployed"]) {
          acc[key] = Number(acc[key] ?? 0) + Number(row[key] ?? 0);
        }
        return acc;
      }, { year: "รวมทั้งหมด" });
      return { rows, summary };
    }

    if (report === "company") {
      const profiles = await prisma.studentProfile.findMany({
        where: { ...where, companyName: { not: null } },
        select: { companyName: true, employment_sector: true, gradYear: true },
      });
      const map = new Map<string, ReportRow>();
      for (const p of profiles) {
        const name = p.companyName?.trim();
        if (!name) continue;
        const row = map.get(name) ?? {
          companyName: name, graduateCount: 0, privateCount: 0, governmentCount: 0,
          stateEnterpriseCount: 0, selfEmployedCount: 0, sectorUnknownCount: 0,
        };
        row.graduateCount = Number(row.graduateCount) + 1;
        const sectorKey = p.employment_sector === "PRIVATE" ? "privateCount"
          : p.employment_sector === "GOVERNMENT" ? "governmentCount"
          : p.employment_sector === "STATE_ENTERPRISE" ? "stateEnterpriseCount"
          : p.employment_sector === "SELF_EMPLOYED" ? "selfEmployedCount"
          : "sectorUnknownCount";
        row[sectorKey] = Number(row[sectorKey]) + 1;
        map.set(name, row);
      }
      return { rows: [...map.values()].sort((a, b) => String(a.companyName).localeCompare(String(b.companyName), "th")) };
    }

    if (report === "history") {
      const history = await prisma.employmentHistory.findMany({
        where: { profile: where },
        select: {
          jobTitle: true, companyName: true, startYear: true, endYear: true, description: true,
          profile: { select: { studentCode: true, firstNameTh: true, lastNameTh: true, department: true, gradYear: true } },
        },
        orderBy: [{ startYear: "desc" }, { createdAt: "desc" }],
      });
      return { rows: history.map((h) => ({
        studentCode: h.profile.studentCode,
        firstNameTh: h.profile.firstNameTh,
        lastNameTh: h.profile.lastNameTh,
        department: h.profile.department,
        gradYear: h.profile.gradYear,
        jobTitle: h.jobTitle,
        companyName: h.companyName,
        startYear: h.startYear,
        endYear: h.endYear,
        description: h.description,
      })) };
    }

    const profiles = await prisma.studentProfile.findMany({
      where,
      select: {
        studentCode: true, firstNameTh: true, lastNameTh: true, department: true,
        entryYear: true, gradYear: true, jobField: true, companyName: true,
        jobStartYear: true, employment_sector: true, continued_from_coop: true,
      },
      orderBy: [{ gradYear: "desc" }, { studentCode: "asc" }],
    });

    const rows = profiles.map((p) => {
      const onTime = p.gradYear !== null && p.gradYear <= p.entryYear + 3;
      const employed = this.hasEmploymentEvidence(p);
      const base: ReportRow = {
        studentCode: p.studentCode,
        firstNameTh: p.firstNameTh,
        lastNameTh: p.lastNameTh,
        department: p.department,
        entryYear: p.entryYear,
        gradYear: p.gradYear,
      };
      if (report === "graduation") {
        return { ...base, graduationStatus: onTime ? "จบตรงเวลา" : "จบล่าช้า" };
      }
      if (report === "employment") {
        return {
          ...base, jobField: p.jobField, companyName: p.companyName,
          jobStartYear: p.jobStartYear,
          employmentSector: p.employment_sector ? (SECTOR_LABEL[p.employment_sector] ?? p.employment_sector) : null,
          continuedFromCoop: p.continued_from_coop ? "ใช่" : "ไม่ใช่",
          employmentStatus: employed ? "มีหลักฐานข้อมูลการทำงาน" : "ไม่พบข้อมูลการทำงาน",
        };
      }
      return base;
    });
    return { rows };
  }

  async getReport(report: ReportType, filters: ReportFilters, jwt: any, set: Context["set"], headers: Context["headers"]) {
    if (!(await this.authorize(jwt, set, headers))) return { message: "ไม่มีสิทธิ์เข้าถึงรายงานนี้" };
    const page = Math.max(1, Math.floor(filters.page ?? 1));
    const pageSize = Math.min(500, Math.max(1, Math.floor(filters.pageSize ?? 25)));
    const result = await this.buildRows(report, filters);
    const start = (page - 1) * pageSize;
    return {
      message: "ดึงข้อมูลรายงานสำเร็จ",
      data: {
        report,
        rows: result.rows.slice(start, start + pageSize),
        total: result.rows.length,
        page,
        pageSize,
        summary: result.summary ?? null,
      },
    };
  }

  async exportXlsx(report: ReportType, filters: ReportFilters, jwt: any, set: Context["set"], headers: Context["headers"]) {
    if (!(await this.authorize(jwt, set, headers))) return null;
    const result = await this.buildRows(report, filters);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Student Graduation System";
    workbook.created = new Date();
    const sheetNames: Record<ReportType, string> = {
      overview: "Overview", graduation: "Graduation", employment: "Employment",
      roster: "Student List", company: "Companies", history: "Work History",
    };
    const sheet = workbook.addWorksheet(sheetNames[report]);
    const rows = result.rows;
    const keys = rows.length ? Object.keys(rows[0]) : REPORT_KEYS[report];
    sheet.columns = keys.map((key) => ({
      header: COLUMN_LABELS[key] ?? key,
      key,
      width: Math.min(36, Math.max(16, (COLUMN_LABELS[key] ?? key).length * 2)),
    }));
    if (result.summary) {
      sheet.addRow(Object.fromEntries(keys.map((key) => [key, result.summary?.[key] ?? ""])));
    }
    rows.forEach((row) => sheet.addRow(row));
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D4ED8" } };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: Math.max(1, keys.length) } };
    const buffer = await workbook.xlsx.writeBuffer();
    return {
      filename: `student-${report}-report.xlsx`,
      bytes: new Uint8Array(buffer),
    };
  }
}
