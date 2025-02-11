import pkg from "pg";
const { Pool } = pkg;

// Create a single pool instance
export const pool = new Pool({
    connectionString:
        "postgresql://neondb_owner:JRPmb0YeDj1n@ep-soft-sun-a5c7o9gz-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require",
    idleTimeoutMillis: 30000,
});

// Handle pool errors
pool.on("error", (err) => {
    console.error("Unexpected error on idle client", err);
});
