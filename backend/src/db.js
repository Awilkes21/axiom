import pkg from "pg";
const { Pool, types } = pkg;

const pool = new Pool({
  connectionString: process.env.DB_URL,
  connectionTimeoutMillis: 5000,
  // Axiom stores UTC in timestamp-without-zone columns. Do not let the API
  // machine's local offset shift calendars or half-hour availability cells.
  types: {
    getTypeParser(oid, format) {
      if (oid === types.builtins.TIMESTAMP && format !== "binary") {
        return (value) => new Date(value + "Z");
      }
      return types.getTypeParser(oid, format);
    },
  },
});

export default pool;
