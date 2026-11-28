import fs from "fs";
const FILE = "./tasks.json";
const read = () => (fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE)) : []);
const write = (d) => fs.writeFileSync(FILE, JSON.stringify(d, null, 2));

export const addTask = (t) => { const d = read(); d.push(t); write(d); };
export const getTask = (id) => read().find((t) => t.taskId === id);
export const updateTask = (id, patch) => {
  const d = read();
  const i = d.findIndex((t) => t.taskId === id);
  if (i >= 0) { d[i] = { ...d[i], ...patch }; write(d); }
  return d[i];
};
export const listTasks = () => read().reverse();
export const stats = () => {
  const d = read();
  const paid = d.filter((t) => t.status === "PAID").length;
  const refunded = d.filter((t) => t.status === "REFUNDED").length;
  const done = paid + refunded;
  return { total: d.length, paid, refunded,
           passRate: done ? +(paid / done * 100).toFixed(1) : 0 };
};