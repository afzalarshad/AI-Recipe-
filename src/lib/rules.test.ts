import { describe, it, expect } from "vitest";
import {
  normalisePkMobile,
  addressProblems,
  holdReasons,
  parseCn,
  findBookForCn,
  rangesOverlap,
  weightCheck,
  type CnBook,
} from "./rules";

describe("phone", () => {
  it("normalises common formats", () => {
    expect(normalisePkMobile("+92 300 1580039")).toBe("03001580039");
    expect(normalisePkMobile("0300-1580039")).toBe("03001580039");
    expect(normalisePkMobile("923001580039")).toBe("03001580039");
    expect(normalisePkMobile("3001580039")).toBe("03001580039");
  });
  it("rejects landlines and junk", () => {
    expect(normalisePkMobile("042-35761234")).toBeNull();
    expect(normalisePkMobile("12345")).toBeNull();
    expect(normalisePkMobile(null)).toBeNull();
  });
});

describe("address", () => {
  it("accepts a normal address", () => {
    expect(addressProblems({ address1: "House 12, Street 4, Block C", city: "Lahore" })).toEqual([]);
  });
  it("flags vague and short addresses", () => {
    expect(addressProblems({ address1: "near masjid", city: "Lahore" })).toContain("Address looks vague");
    expect(addressProblems({ address1: "Lahore", city: "Lahore" })).toContain("Address too short");
    expect(addressProblems({ address1: "House 1 Street 2 Block A", city: "" })).toContain("City is empty");
  });
  it("checks city against the courier list when given", () => {
    const cities = new Set(["lahore", "karachi"]);
    expect(addressProblems({ address1: "House 12, Street 4, Block C", city: "Atlantis" }, cities)[0]).toMatch(/not in Leopards/);
  });
});

describe("holdReasons", () => {
  it("releases a clean paid order", () => {
    expect(
      holdReasons({ address1: "House 12, Street 4, Block C", city: "Lahore", phone: "03001234567", financialStatus: "paid" }),
    ).toEqual([]);
  });
  it("holds unpaid, risky and duplicate orders", () => {
    const r = holdReasons({
      address1: "House 12, Street 4, Block C",
      city: "Lahore",
      phone: "03001234567",
      financialStatus: "pending",
      riskLevel: "HIGH",
      duplicateOpenOrders: 1,
    });
    expect(r).toHaveLength(3);
  });
});

describe("CN stickers", () => {
  const books: CnBook[] = [
    { id: 1, prefix: "LE", firstNo: 1000, lastNo: 1099, digits: 7, status: "open" },
    { id: 2, prefix: "", firstNo: 500000, lastNo: 500049, digits: 9, status: "closed" },
  ];
  it("parses prefix and number", () => {
    expect(parseCn(" le0001050 ")).toEqual({ prefix: "LE", num: 1050, digits: 7 });
    expect(parseCn("hello")).toBeNull();
  });
  it("finds the book for a sticker in range", () => {
    const r = findBookForCn("LE0001050", books);
    expect(r.ok && r.book.id).toBe(1);
  });
  it("rejects out of range, closed book and wrong width", () => {
    expect(findBookForCn("LE0001100", books).ok).toBe(false);
    expect(findBookForCn("000500010", books).ok).toBe(false);
    expect(findBookForCn("LE001050", books).ok).toBe(false);
  });
  it("detects overlapping books", () => {
    expect(rangesOverlap({ prefix: "LE", firstNo: 1, lastNo: 10, digits: 7 }, { prefix: "LE", firstNo: 10, lastNo: 20, digits: 7 })).toBe(true);
    expect(rangesOverlap({ prefix: "LE", firstNo: 1, lastNo: 10, digits: 7 }, { prefix: "LE", firstNo: 11, lastNo: 20, digits: 7 })).toBe(false);
  });
});

describe("weight check", () => {
  it("allows ±10%", () => {
    expect(weightCheck(1000, 1100).ok).toBe(true);
    expect(weightCheck(1000, 899).ok).toBe(false);
  });
});
