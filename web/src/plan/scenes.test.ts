import { readSceneList } from "./scenes";

describe("reading a scene list", () => {
  it("makes each numbered line a scene, with the short name it starts with", () => {
    expect(readSceneList("1. Open: A doorbell rings.\n2. The receptor - The protein that the signal fits.\n3) Inside the cell the message is passed on.")).toEqual({
      kind: "scenes",
      scenes: [
        { name: "Open", text: "A doorbell rings." },
        { name: "The receptor", text: "The protein that the signal fits." },
        { text: "Inside the cell the message is passed on." },
      ],
    });
  });

  it("keeps a line under a scene with it, and one line before the list as its lead", () => {
    expect(readSceneList("Five scenes:\n\n- Parts\n  shown one by one\n- Motion")).toEqual({ kind: "scenes", lead: "Five scenes:", scenes: [{ text: "Parts shown one by one" }, { text: "Motion" }] });
  });

  it("takes one short line a scene when there are no numbers", () => {
    expect(readSceneList("Open: a doorbell\nClose: back to the doorbell")).toEqual({ kind: "scenes", scenes: [{ name: "Open", text: "a doorbell" }, { name: "Close", text: "back to the doorbell" }] });
  });

  it("does not take a long first clause for a name", () => {
    expect(readSceneList("1. A cell that has noticed something in the world around it: it answers.\n2. Done")).toMatchObject({ scenes: [{ text: "A cell that has noticed something in the world around it: it answers." }, { text: "Done" }] });
  });

  it("leaves text that is not a list as its paragraphs", () => {
    expect(readSceneList("The video opens on a doorbell.\nThen it follows the signal inside.\n\nIt ends on the answer.")).toEqual({ kind: "text", paragraphs: ["The video opens on a doorbell. Then it follows the signal inside.", "It ends on the answer."] });
    expect(readSceneList("One scene only.")).toEqual({ kind: "text", paragraphs: ["One scene only."] });
  });
});
