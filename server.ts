import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";
import os from "os";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Database path configuration
const isProd = process.env.NODE_ENV === "production";
const dbDir = isProd ? "/data" : __dirname;
const dbPath = path.join(dbDir, "attendance.db");

// Ensure directory exists in production (for Render persistent disk)
if (isProd && !fs.existsSync(dbDir)) {
  try {
    fs.mkdirSync(dbDir, { recursive: true });
  } catch (err) {
    console.error("Failed to create database directory:", err);
  }
}

const db = new Database(dbPath);

// Initialize database
db.exec(`
  CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    position TEXT,
    department TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_name TEXT NOT NULL,
    type TEXT CHECK(type IN ('IN', 'OUT')) NOT NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    photo TEXT,
    latitude REAL,
    longitude REAL,
    location_name TEXT
  );
`);

// Seed admin if not exists
const adminExists = db.prepare("SELECT * FROM admins WHERE username = ?").get('admin');
if (!adminExists) {
  db.prepare("INSERT INTO admins (username, password) VALUES (?, ?)").run('admin', 'admin123');
}

function getLocalIp() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]!) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

async function startServer() {
  const app = express();
  const PORT = process.env.PORT || 3000;

  app.use(express.json({ limit: '10mb' }));

  // Auth API
  app.post("/api/admin/login", (req, res) => {
    const { username, password } = req.body;
    const admin = db.prepare("SELECT * FROM admins WHERE username = ? AND password = ?").get(username, password);
    if (admin) {
      res.json({ success: true, token: 'mock-admin-token' });
    } else {
      res.status(401).json({ error: "Invalid credentials" });
    }
  });

  // Employee API
  app.get("/api/employees", (req, res) => {
    try {
      const rows = db.prepare("SELECT * FROM employees ORDER BY name ASC").all();
      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch employees" });
    }
  });

  app.post("/api/employees", (req, res) => {
    const { name, position, department } = req.body;
    try {
      const stmt = db.prepare("INSERT INTO employees (name, position, department) VALUES (?, ?, ?)");
      const result = stmt.run(name, position, department);
      res.json({ id: result.lastInsertRowid, status: "success" });
    } catch (error) {
      res.status(500).json({ error: "Failed to add employee" });
    }
  });

  app.put("/api/employees/:id", (req, res) => {
    const { name, position, department } = req.body;
    try {
      db.prepare("UPDATE employees SET name = ?, position = ?, department = ? WHERE id = ?")
        .run(name, position, department, req.params.id);
      res.json({ status: "success" });
    } catch (error) {
      res.status(500).json({ error: "Failed to update employee" });
    }
  });

  app.delete("/api/employees/:id", (req, res) => {
    try {
      db.prepare("DELETE FROM employees WHERE id = ?").run(req.params.id);
      res.json({ status: "success" });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete employee" });
    }
  });

  // Attendance API
  app.get("/api/attendance", (req, res) => {
    try {
      const rows = db.prepare("SELECT * FROM attendance ORDER BY timestamp DESC").all();
      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch attendance records" });
    }
  });

  app.post("/api/attendance", (req, res) => {
    const { employee_name, type, photo, latitude, longitude, location_name, timestamp } = req.body;
    
    if (!employee_name || !type) {
      return res.status(400).json({ error: "Employee name and type are required" });
    }

    try {
      const stmt = db.prepare(`
        INSERT INTO attendance (employee_name, type, photo, latitude, longitude, location_name, timestamp)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      const result = stmt.run(
        employee_name, 
        type, 
        photo, 
        latitude, 
        longitude, 
        location_name, 
        timestamp || new Date().toISOString()
      );
      res.json({ id: result.lastInsertRowid, status: "success" });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: "Failed to record attendance" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    const localIp = getLocalIp();
    console.log(`\n  Absensi Koperasi System is running!`);
    console.log(`  > Local:    http://localhost:${PORT}`);
    console.log(`  > Network:  http://${localIp}:${PORT}\n`);
  });
}

startServer();
