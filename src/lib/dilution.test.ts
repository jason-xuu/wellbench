import { describe, expect, it } from "vitest";
import { buildSerialDilutionPlan, inferDilutionDirection } from "./dilution";
import { createEmptyPlate } from "./parser";

describe("serial dilution generator", () => {
  it("generates vertical 3x serial dilution with trailing blank in duplicate columns", () => {
    const plate = createEmptyPlate();
    const selected = plate.filter((w) => w.col <= 1 && w.row <= 7); // A1:B8 (8 rows x 2 cols)

    expect(inferDilutionDirection(selected)).toBe("down");
    const plan = buildSerialDilutionPlan(selected, {
      topConc: 2000,
      factor: 3,
      direction: "down",
      lastIsBlank: true,
    });

    expect(plan.levels).toBe(8);
    expect(plan.replicatesPerLevel).toBe(2);
    expect(plan.patches["A1"]?.concentration).toBe(2000);
    expect(plan.patches["A2"]?.sampleId).toBe("STD-1");
    expect(plan.patches["B1"]?.concentration).toBe(666.7);
    expect(plan.patches["C1"]?.concentration).toBe(222.2);
    expect(plan.patches["H1"]?.role).toBe("blank");
    expect(plan.patches["H2"]?.concentration).toBe(0);
  });

  it("infers horizontal direction for row-based standards and fills across columns", () => {
    const plate = createEmptyPlate();
    const selected = plate.filter((w) => w.row <= 1 && w.col <= 6); // A1:G2 (2 rows x 7 cols)

    expect(inferDilutionDirection(selected)).toBe("across");
    const plan = buildSerialDilutionPlan(selected, {
      topConc: 1000,
      factor: 2,
      direction: "across",
      lastIsBlank: false,
    });

    expect(plan.levels).toBe(7);
    expect(plan.replicatesPerLevel).toBe(2);
    expect(plan.patches["A1"]?.concentration).toBe(1000);
    expect(plan.patches["B1"]?.concentration).toBe(1000);
    expect(plan.patches["A2"]?.concentration).toBe(500);
    expect(plan.patches["B7"]?.concentration).toBe(15.63);
  });
});
