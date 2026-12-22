/* eslint-disable prettier/prettier */
// toLocaleDateString — banned
const a = new Date().toLocaleDateString();
// new Date(...).toLocaleString — banned
const b = new Date("2026-05-26").toLocaleString();
// toLocaleString with an explicit locale — banned for dates
const c = new Date().toLocaleString("en-GB");
// Intl.DateTimeFormat — banned
const d = new Intl.DateTimeFormat("en-GB", { year: "numeric" });
export { a, b, c, d };
