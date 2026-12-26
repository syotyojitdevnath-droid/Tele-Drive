import { beforeEach, describe, expect, it } from "vitest";
import { mappingForFolder, useDownloadMappings } from "../downloadMappings";

describe("download folder mappings", () => {
  beforeEach(() => {
    useDownloadMappings.setState({
      mappings: [],
      defaultDestUri: null,
      defaultDestLabel: null,
    });
  });

  it("matches the exact TeleDrive folder and replaces a mapping for the same path", () => {
    useDownloadMappings.getState().addMapping({
      sourcePath: "Picture/",
      destUri: "content://tree/pictures",
      destLabel: "DCIM/MyPictures",
    });
    useDownloadMappings.getState().addMapping({
      sourcePath: "/Picture",
      destUri: "content://tree/pictures-2",
      destLabel: "DCIM/MyPictures",
    });
    expect(useDownloadMappings.getState().mappings).toHaveLength(1);
    expect(mappingForFolder("/Picture")?.destUri).toBe("content://tree/pictures-2");
    expect(mappingForFolder("/Picture/Summer")).toBeNull();
  });

  it("keeps a separate mapping for another folder", () => {
    const { addMapping } = useDownloadMappings.getState();
    addMapping({ sourcePath: "/Documents", destUri: "content://docs", destLabel: "Documents" });
    addMapping({ sourcePath: "/Videos", destUri: "content://videos", destLabel: "Movies" });
    expect(mappingForFolder("/Documents")?.destLabel).toBe("Documents");
    expect(mappingForFolder("/Videos")?.destLabel).toBe("Movies");
    useDownloadMappings.getState().removeMapping(useDownloadMappings.getState().mappings[0].id);
    expect(mappingForFolder("/Documents")).toBeNull();
  });
});
