import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import cookieParser from "cookie-parser";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const JWT_SECRET = process.env.JWT_SECRET || "cardi-ai-secret-key";
const db = new Database("cardi-ai.db");

// Initialize Database
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    password TEXT,
    role TEXT, -- 'admin', 'doctor', 'nurse'
    approved INTEGER DEFAULT 0 -- 0: pending, 1: approved
  );

  CREATE TABLE IF NOT EXISTS patients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    age INTEGER,
    gender TEXT,
    registered_by INTEGER,
    FOREIGN KEY(registered_by) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS ecg_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER,
    doctor_id INTEGER,
    bpm INTEGER,
    hrv INTEGER,
    diagnosis TEXT,
    ml_classification TEXT,
    waveform_data TEXT, -- JSON string
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(patient_id) REFERENCES patients(id),
    FOREIGN KEY(doctor_id) REFERENCES users(id)
  );
`);

// Create default admin if not exists
const adminExists = db.prepare("SELECT * FROM users WHERE role = 'admin'").get();
if (!adminExists) {
  const hashedPassword = bcrypt.hashSync("admin123", 10);
  db.prepare("INSERT INTO users (username, password, role, approved) VALUES (?, ?, ?, ?)").run(
    "admin",
    hashedPassword,
    "admin",
    1
  );
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());
  app.use(cookieParser());
  app.use(express.static("public"));

  // Auth Middleware
  const authenticate = (req: any, res: any, next: any) => {
    const token = req.cookies.token;
    if (!token) return res.status(401).json({ error: "Unauthorized" });
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      req.user = decoded;
      next();
    } catch (err) {
      res.status(401).json({ error: "Invalid token" });
    }
  };

  // API Routes
  app.post("/api/auth/register", (req, res) => {
    const { username, password, role } = req.body;
    const hashedPassword = bcrypt.hashSync(password, 10);
    const approved = role === 'admin' ? 1 : 0; // Admin auto-approved for demo, others need approval
    try {
      db.prepare("INSERT INTO users (username, password, role, approved) VALUES (?, ?, ?, ?)").run(
        username,
        hashedPassword,
        role,
        approved
      );
      res.json({ message: "Registration successful. Waiting for admin approval." });
    } catch (err) {
      res.status(400).json({ error: "Username already exists" });
    }
  });

  app.post("/api/auth/login", (req, res) => {
    const { username, password } = req.body;
    const user: any = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
    if (!user || !bcrypt.compareSync(password, user.password)) {
      return res.status(401).json({ error: "Invalid credentials" });
    }
    if (!user.approved) {
      return res.status(403).json({ error: "Account pending admin approval" });
    }
    const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET);
    res.cookie("token", token, { httpOnly: true, secure: true, sameSite: 'none' });
    res.json({ id: user.id, username: user.username, role: user.role });
  });

  app.post("/api/auth/logout", (req, res) => {
    res.clearCookie("token");
    res.json({ message: "Logged out" });
  });

  app.get("/api/auth/me", (req, res) => {
    const token = req.cookies.token;
    if (!token) return res.status(401).json({ error: "Not logged in" });
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      res.json(decoded);
    } catch (err) {
      res.status(401).json({ error: "Invalid token" });
    }
  });

  // Admin Routes
  app.get("/api/admin/pending-users", authenticate, (req: any, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: "Forbidden" });
    const users = db.prepare("SELECT id, username, role FROM users WHERE approved = 0").all();
    res.json(users);
  });

  app.post("/api/admin/approve-user", authenticate, (req: any, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: "Forbidden" });
    const { userId } = req.body;
    db.prepare("UPDATE users SET approved = 1 WHERE id = ?").run(userId);
    res.json({ message: "User approved" });
  });

  // Patient Routes
  app.get("/api/patients", authenticate, (req, res) => {
    const patients = db.prepare("SELECT * FROM patients").all();
    res.json(patients);
  });

  app.post("/api/patients", authenticate, (req: any, res) => {
    const { name, age, gender } = req.body;
    db.prepare("INSERT INTO patients (name, age, gender, registered_by) VALUES (?, ?, ?, ?)").run(
      name,
      age,
      gender,
      req.user.id
    );
    res.json({ message: "Patient registered" });
  });

  // ECG Record Routes
  app.post("/api/ecg-records", authenticate, (req: any, res) => {
    const { patientId, bpm, hrv, diagnosis, ml_classification, waveformData } = req.body;
    db.prepare("INSERT INTO ecg_records (patient_id, doctor_id, bpm, hrv, diagnosis, ml_classification, waveform_data) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      patientId,
      req.user.id,
      bpm,
      hrv,
      diagnosis,
      ml_classification,
      JSON.stringify(waveformData)
    );
    res.json({ message: "ECG record saved" });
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
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
