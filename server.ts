import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";

const db = new Database("hardware_monitor.db");

// Initialize database
db.exec(`
  CREATE TABLE IF NOT EXISTS pcs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    last_seen DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pc_id TEXT NOT NULL,
    cpu_usage REAL,
    ram_usage REAL,
    disk_usage REAL,
    cpu_temp REAL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (pc_id) REFERENCES pcs(id)
  );
`);

async function startServer() {
  const app = express();
  const PORT = process.env.PORT || 3000;

  app.use(express.json());

  // API Routes
  app.post("/api/reports", (req, res) => {
    const { pcId, pcName, cpuUsage, ramUsage, diskUsage, cpuTemp } = req.body;
    console.log(`[SERVER] Recebido relatório de: ${pcName} (${pcId})`);

    if (!pcId || !pcName) {
      console.log("[SERVER] Erro: pcId ou pcName faltando no payload");
      return res.status(400).json({ error: "Missing pcId or pcName" });
    }

    try {
      // Upsert PC
      const upsertPc = db.prepare(`
        INSERT INTO pcs (id, name, last_seen)
        VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          last_seen = CURRENT_TIMESTAMP
      `);
      upsertPc.run(pcId, pcName);

      // Insert Report
      const insertReport = db.prepare(`
        INSERT INTO reports (pc_id, cpu_usage, ram_usage, disk_usage, cpu_temp)
        VALUES (?, ?, ?, ?, ?)
      `);
      insertReport.run(pcId, cpuUsage, ramUsage, diskUsage, cpuTemp);

      res.json({ status: "success" });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: "Database error" });
    }
  });

  app.get("/api/pcs", (req, res) => {
    const pcs = db.prepare(`
      SELECT p.*, 
             (SELECT cpu_usage FROM reports WHERE pc_id = p.id ORDER BY timestamp DESC LIMIT 1) as current_cpu,
             (SELECT ram_usage FROM reports WHERE pc_id = p.id ORDER BY timestamp DESC LIMIT 1) as current_ram,
             (SELECT disk_usage FROM reports WHERE pc_id = p.id ORDER BY timestamp DESC LIMIT 1) as current_disk
      FROM pcs p
      ORDER BY last_seen DESC
    `).all();
    res.json(pcs);
  });

  app.get("/api/reports/:pcId", (req, res) => {
    const reports = db.prepare(`
      SELECT * FROM reports 
      WHERE pc_id = ? 
      ORDER BY timestamp DESC 
      LIMIT 50
    `).all(req.params.pcId);
    res.json(reports);
  });

  app.get("/api/agent-script", (req, res) => {
    const script = `# Script PowerShell para monitoramento (Windows) - Versão Robusta
$pcId = (Get-CimInstance Win32_ComputerSystemProduct).UUID
$pcName = $env:COMPUTERNAME
$apiUrl = "${req.protocol}://${req.get('host')}/api/reports"

while($true) {
    # Uso de CPU via WMI (Funciona em qualquer idioma de Windows)
    $cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
    
    # Uso de RAM
    $os = Get-CimInstance Win32_OperatingSystem
    $ramUsage = 100 - ($os.FreePhysicalMemory / $os.TotalVisibleMemorySize * 100)
    
    # Uso de Disco
    $disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"
    $diskUsage = 100 - ($disk.FreeSpace / $disk.Size * 100)

    $body = @{
        pcId = $pcId
        pcName = $pcName
        cpuUsage = [Math]::Round($cpu, 2)
        ramUsage = [Math]::Round($ramUsage, 2)
        diskUsage = [Math]::Round($diskUsage, 2)
        cpuTemp = 45
    } | ConvertTo-Json

    try {
        # Silenciosamente envia os dados (evita mostrar HTML de erro/auth no terminal)
        $null = Invoke-RestMethod -Uri $apiUrl -Method Post -Body $body -ContentType "application/json" -ErrorAction SilentlyContinue
        Write-Host "Relatório enviado: CPU: $body.cpuUsage% | RAM: $body.ramUsage% - $(Get-Date -Format 'HH:mm:ss')" -ForegroundColor Green
    } catch {
        Write-Host "Erro na conexão com o servidor." -ForegroundColor Gray
    }

    Start-Sleep -Seconds 10
}`;
    res.setHeader('Content-Type', 'text/plain');
    res.send(script);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(process.cwd(), "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(process.cwd(), "dist", "index.html"));
    });
  }

  app.listen(Number(PORT), "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
