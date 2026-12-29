import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const schemaPath = join(root, "prisma", "schema.prisma");
const migrationsDir = join(root, "prisma", "migrations");

if (!existsSync(schemaPath) || !existsSync(migrationsDir)) {
  console.error("Missing prisma/schema.prisma or prisma/migrations");
  process.exit(1);
}

execFileSync("npx", ["prisma", "validate"], {
  stdio: "inherit",
  env: {
    ...process.env,
    DATABASE_URL:
      process.env.DATABASE_URL?.trim() ||
      "postgresql://postgres:postgres@127.0.0.1:5432/meridian",
  },
});

const schemaText = readFileSync(schemaPath, "utf8");
const migrationFiles = readdirSync(migrationsDir)
  .sort()
  .map((entry) => join(migrationsDir, entry, "migration.sql"))
  .filter((file) => existsSync(file));

const combinedSql = migrationFiles
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");

// Verify every model in schema.prisma is created by the migration sequence.
const modelMatches = [...schemaText.matchAll(/^model\s+([A-Za-z0-9_]+)\s*\{/gm)].map(
  (m) => m[1],
);

const missingModels = modelMatches.filter(
  (model) => !new RegExp(`CREATE TABLE(?: IF NOT EXISTS)?\\s+"${model}"`).test(combinedSql),
);

// Verify critical reconciled raw SQL columns are reflected in schema.prisma.
const requiredSchemaTokens = [
  "searchVector",
  'Unsupported("tsvector")',
  'Unsupported("vector(768)")',
  "keyVersion",
  "totpKeyVersion",
  "docVersion",
  "snapshotSeq",
];

const missingSchemaTokens = requiredSchemaTokens.filter(
  (token) => !schemaText.includes(token),
);

if (missingModels.length > 0 || missingSchemaTokens.length > 0) {
  console.error("Prisma schema/migration drift detected:", {
    missingModels,
    missingSchemaTokens,
  });
  process.exit(1);
}

console.info(
  `db:check passed (${modelMatches.length} models across ${migrationFiles.length} migrations)`,
);
