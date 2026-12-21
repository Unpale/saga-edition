import fs from "node:fs"; import { pathToFileURL } from "node:url"; import path from "node:path";
const slug = s => s.toLowerCase().replace(/['"]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
for ( const f of ["skills-out-1.mjs", "skills-out-2.mjs", "skills-out-3.mjs"] ) {
  const { PARTS } = await import(pathToFileURL(path.resolve("tools/authoring/skills", f)));
  for ( const list of Object.values(PARTS) ) for ( const [page, name, , o] of list ) if ( o.action === "free" ) {
    const file = `packs/_source/skill-uses/${slug(page)}-${slug(name)}.json`; const d = JSON.parse(fs.readFileSync(file, "utf8"));
    console.log(name, "| was:", JSON.stringify(d.system.action), "| time:", d.system.time);
    if ( d.system.action !== "free" ) { d.system.action = "free"; fs.writeFileSync(file, JSON.stringify(d, null, 2) + "\n"); }
  }
}
