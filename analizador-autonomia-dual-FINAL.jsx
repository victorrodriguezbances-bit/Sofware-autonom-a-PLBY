import React, { useState, useMemo } from 'react';
import { Upload, Battery, Download, AlertCircle, Filter, BarChart3, Search, Zap } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, LineChart, Line } from 'recharts';

export default function BatteryAnalyzerDual() {
  const [activeTab, setActiveTab] = useState('neteco'); // 'neteco' or 'smu'
  
  // Estados NetEco
  const [filesNetEco, setFilesNetEco] = useState([]);
  const [resultsNetEco, setResultsNetEco] = useState(null);
  const [allSitesNetEco, setAllSitesNetEco] = useState([]);
  const [analyzingNetEco, setAnalyzingNetEco] = useState(false);
  
  // Estados SMU
  const [filesSMU, setFilesSMU] = useState([]);
  const [resultsSMU, setResultsSMU] = useState(null);
  const [allSitesSMU, setAllSitesSMU] = useState([]);
  const [analyzingSMU, setAnalyzingSMU] = useState(false);
  
  // Estados comunes de filtros
  const [dateStart, setDateStart] = useState('');
  const [dateEnd, setDateEnd] = useState('');
  const [showGraphs, setShowGraphs] = useState(true);
  const [sortBy, setSortBy] = useState('autonomy-desc');
  const [filterConfidence, setFilterConfidence] = useState('all');
  const [filterRange, setFilterRange] = useState('all');
  const [filterSite, setFilterSite] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState('detailed');
  
  // Estados específicos SMU
  const [showReferenciales, setShowReferenciales] = useState(false);
  const [filterEventType, setFilterEventType] = useState('all'); // 'all', 'confirmados', 'referenciales'
  
  // Estados para gráficas temporales
  const [showTemporalChart, setShowTemporalChart] = useState(true);
  const [overlayCharts, setOverlayCharts] = useState(false);

  // ===================== NETECO ANALYZER =====================
  const handleFilesNetEco = async (e) => {
    const uploadedFiles = Array.from(e.target.files);
    if (uploadedFiles.length === 0) return;
    
    setFilesNetEco(uploadedFiles);
    setAnalyzingNetEco(true);
    
    try {
      const allResults = [];
      
      for (const file of uploadedFiles) {
        const text = await file.text();
        const result = analyzeFileNetEco(text);
        if (result) {
          // Si ya tiene autonomías con siteName, no necesitamos extraerlo del nombre del archivo
          if (result.autonomies.length > 0 && result.autonomies[0].siteName) {
            allResults.push({ ...result, fileName: file.name });
          } else {
            // Si no tiene siteName, extraerlo del nombre del archivo (archivos legacy)
            const siteName = file.name.match(/([A-Z]+)/)?.[0] || file.name.replace(/\.(csv|txt|log)$/i, '');
            allResults.push({ ...result, siteName, fileName: file.name });
          }
        }
      }
      
      setAllSitesNetEco(allResults);
      
      if (allResults.length > 0) {
        const allAutonomies = allResults.flatMap(r => 
          r.autonomies.map(a => a.siteName ? a : { ...a, siteName: r.siteName })
        );
        
        // Contar sitios únicos
        const uniqueSites = [...new Set(allAutonomies.map(a => a.siteName))].filter(Boolean);
        
        const consolidated = {
          totalLogs: allResults.reduce((s, r) => s + r.totalLogs, 0),
          acCount: allResults.reduce((s, r) => s + r.acCount, 0),
          commCount: allResults.reduce((s, r) => s + r.commCount, 0),
          blvdCount: allResults.reduce((s, r) => s + r.blvdCount, 0),
          sitesCount: uniqueSites.length,
          autonomies: allAutonomies.sort((a, b) => b.hours - a.hours)
        };
        setResultsNetEco(consolidated);
      }
      
    } catch (err) {
      alert('Error NetEco: ' + err.message);
    }
    
    setAnalyzingNetEco(false);
  };

  // Función auxiliar para parsear CSV correctamente
  const parseCSVLine = (line) => {
    const values = [];
    let current = '';
    let inQuotes = false;
    
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      const nextChar = line[i + 1];
      
      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          current += '"';
          i++; // Skip next quote
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === ',' && !inQuotes) {
        values.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    values.push(current.trim());
    return values;
  };

  const analyzeFileNetEco = (text) => {
    try {
      // Remover BOM si existe
      text = text.replace(/^\uFEFF/, '');
      
      const lines = text.split(/\r?\n/).filter(l => l.trim());
      
      // Buscar el header real (la línea que tiene las columnas separadas por comas)
      let headerIdx = lines.findIndex(l => l.includes('","Severity","Name","Site Name"'));
      if (headerIdx === -1) {
        headerIdx = lines.findIndex(l => l.includes('"Severity","Name"'));
      }
      if (headerIdx === -1) {
        throw new Error('No se encontró la línea de encabezado en el archivo CSV');
      }
      
      const headers = parseCSVLine(lines[headerIdx]);
      const logs = [];
      
      for (let i = headerIdx + 1; i < lines.length; i++) {
        if (!lines[i].trim()) continue;
        const vals = parseCSVLine(lines[i]);
        const log = {};
        headers.forEach((h, idx) => {
          log[h] = vals[idx] || '';
        });
        logs.push(log);
      }

      const acFails = [];
      const comms = [];
      const blvds = [];

      logs.forEach((log) => {
        const name = (log.Name || '').toLowerCase();
        const ts = log['Last Occurred'] || '';
        const clearedOn = log['Cleared On'] || '';
        const device = log.Device || '';
        const siteName = log['Site Name'] || '';
        
        if (name.includes('ac failure') && ts && clearedOn) {
          acFails.push({ log, ts, clearedOn, device, siteName });
        }
        if (name.includes('communication') && name.includes('abnormal')) {
          comms.push({ log, ts, device, siteName });
        }
        if (name.includes('blvd') && !name.includes('llvd')) {
          blvds.push({ log, ts, device, siteName });
        }
      });
      
      // CRÍTICO: Ordenar Communications cronológicamente (más antigua primero)
      // Esto asegura que .find() retorne la PRIMERA cronológicamente
      comms.sort((a, b) => {
        const timeA = new Date(a.ts).getTime();
        const timeB = new Date(b.ts).getTime();
        return timeA - timeB;
      });

      const autonomies = [];
      
      acFails.forEach(ac => {
        const acStartTime = new Date(ac.ts).getTime();
        const acEndTime = new Date(ac.clearedOn).getTime();
        
        if (!acStartTime || !acEndTime) return;
        if (acEndTime <= acStartTime) return;
        
        // Buscar BLVD del mismo sitio
        const blvdDuringAC = blvds.find(b => {
          const bt = new Date(b.ts).getTime();
          return bt && bt >= acStartTime && bt <= acEndTime && b.siteName === ac.siteName;
        });
        
        let commDuringAC;
        
        // ⚡ REGLA CRÍTICA NetEco: Manejo de múltiples Communications
        // Si existe BLVD + múltiples "Communication Between NMS And NE Is Abnormal":
        // → Tomar la PRIMERA Communication que surge INMEDIATAMENTE POSTERIOR 
        //   al inicio de la alarma BLVD
        // Esto da mayor precisión ya que BLVD indica el momento real de descarga
        if (blvdDuringAC) {
          const blvdTime = new Date(blvdDuringAC.ts).getTime();
          commDuringAC = comms.find(c => {
            const ct = new Date(c.ts).getTime();
            // .find() retorna la PRIMERA que cumple: ct > blvdTime y del mismo sitio
            return ct && ct > blvdTime && ct <= acEndTime && c.siteName === ac.siteName;
          });
        } else {
          // Si NO hay BLVD, tomar la primera Communication dentro del periodo AC del mismo sitio
          commDuringAC = comms.find(c => {
            const ct = new Date(c.ts).getTime();
            return ct && ct >= acStartTime && ct <= acEndTime && c.siteName === ac.siteName;
          });
        }
        
        if (!commDuringAC) return;
        
        const commTime = new Date(commDuringAC.ts).getTime();
        const diffHours = (commTime - acStartTime) / (1000 * 60 * 60);
        
        const days = Math.floor(diffHours / 24);
        const hours = Math.floor(diffHours % 24);
        const mins = Math.floor((diffHours % 1) * 60);
        const fmt = days > 0 ? `${days}d ${hours}h ${mins}m` : `${hours}h ${mins}m`;
        
        const acDurationMs = acEndTime - acStartTime;
        const acDurMinutes = Math.floor(acDurationMs / (1000 * 60));
        const acDurSeconds = Math.floor((acDurationMs % (1000 * 60)) / 1000);
        const acDurHours = Math.floor(acDurationMs / (1000 * 60 * 60));
        const acDuration = acDurHours > 0 
          ? `${acDurHours}h ${acDurMinutes % 60}m`
          : acDurMinutes > 0 
            ? `${acDurMinutes}m ${acDurSeconds}s` 
            : `${acDurSeconds}s`;
        
        let timeToBlvd = '';
        let blvdToComm = '';
        
        if (blvdDuringAC) {
          const blvdTime = new Date(blvdDuringAC.ts).getTime();
          
          const toBlvdMs = blvdTime - acStartTime;
          const toBlvdMinutes = Math.floor(toBlvdMs / (1000 * 60));
          const toBlvdSeconds = Math.floor((toBlvdMs % (1000 * 60)) / 1000);
          timeToBlvd = toBlvdMinutes > 0 ? `${toBlvdMinutes}m ${toBlvdSeconds}s` : `${toBlvdSeconds}s`;
          
          const blvdToCommMs = commTime - blvdTime;
          const blvdToCommHours = Math.floor(blvdToCommMs / (1000 * 60 * 60));
          const blvdToCommMins = Math.floor((blvdToCommMs % (1000 * 60 * 60)) / (1000 * 60));
          blvdToComm = blvdToCommHours > 0 
            ? `${blvdToCommHours}h ${blvdToCommMins}m`
            : `${blvdToCommMins}m`;
        }
        
        autonomies.push({
          siteName: ac.siteName,
          acTime: ac.ts,
          acClearedTime: ac.clearedOn,
          acDuration,
          commTime: commDuringAC.ts,
          hours: diffHours.toFixed(2),
          fmt,
          hasBLVD: !!blvdDuringAC,
          blvdTime: blvdDuringAC ? blvdDuringAC.ts : '',
          timeToBlvd,
          blvdToComm,
          days,
          hoursOnly: hours,
          mins,
          acDevice: ac.device,
          blvdDevice: blvdDuringAC ? blvdDuringAC.device : '',
          commDevice: commDuringAC.device
        });
      });

      return {
        totalLogs: logs.length,
        acCount: acFails.length,
        commCount: comms.length,
        blvdCount: blvds.length,
        autonomies: autonomies.sort((a, b) => b.hours - a.hours)
      };
    } catch (err) {
      console.error(err);
      return null;
    }
  };

  // ===================== SMU ANALYZER =====================
  
  // Helper: Limpiar texto HTML UTF-16 (espacios entre caracteres)
  const cleanUTF16HTML = (text) => {
    // Remover BOM
    let cleaned = text.replace(/^\uFFFE/g, '').replace(/^\uFEFF/g, '');
    
    // Si tiene el patrón UTF-16 con espacios entre caracteres (< T D >)
    // Necesitamos remover SOLO los espacios entre caracteres dentro de tags
    // pero mantener los espacios normales dentro del contenido
    
    // El archivo tiene formato: < T D > contenido < / T D >
    // Debemos convertirlo a: <TD>contenido</TD>
    
    // Primero, identificar y limpiar tags HTML
    cleaned = cleaned.replace(/< \s*\/?\s*([A-Z]+[A-Z0-9]*)\s*([^>]*)>/gi, (match, tagName, attrs) => {
      // Limpiar espacios en el nombre del tag
      const cleanTagName = tagName.replace(/\s+/g, '');
      // Limpiar espacios en los atributos
      const cleanAttrs = attrs.replace(/\s+/g, ' ').trim();
      // Detectar si es tag de cierre
      const isClosing = match.trim().startsWith('</') || match.trim().startsWith('< /');
      return isClosing ? `</${cleanTagName}>` : `<${cleanTagName}${cleanAttrs ? ' ' + cleanAttrs : ''}>`;
    });
    
    return cleaned;
  };
  
  const handleFilesSMU = async (e) => {
    const uploadedFiles = Array.from(e.target.files);
    if (uploadedFiles.length === 0) return;
    
    setFilesSMU(uploadedFiles);
    setAnalyzingSMU(true);
    
    try {
      const allResults = [];
      
      for (const file of uploadedFiles) {
        const text = await file.text();
        const result = analyzeFileSMU(text);
        if (result) {
          const siteName = file.name.match(/([A-Z]+)/)?.[0] || file.name.replace(/\.(csv|txt|log|htm|html)$/i, '');
          allResults.push({ ...result, siteName, fileName: file.name });
        }
      }
      
      setAllSitesSMU(allResults);
      
      if (allResults.length > 0) {
        const consolidated = {
          totalLogs: allResults.reduce((s, r) => s + r.totalLogs, 0),
          mainsCount: allResults.reduce((s, r) => s + r.mainsCount, 0),
          blvdCount: allResults.reduce((s, r) => s + r.blvdCount, 0),
          sitesCount: allResults.length,
          autonomies: allResults.flatMap(r => 
            r.autonomies.map(a => ({ ...a, siteName: r.siteName }))
          ).sort((a, b) => b.hours - a.hours),
          referenciales: allResults.flatMap(r => 
            r.referenciales.map(a => ({ ...a, siteName: r.siteName }))
          ).sort((a, b) => b.hours - a.hours),
          confirmadosCount: allResults.reduce((s, r) => s + r.confirmadosCount, 0),
          referencialesCount: allResults.reduce((s, r) => s + r.referencialesCount, 0)
        };
        setResultsSMU(consolidated);
      }
      
    } catch (err) {
      alert('Error SMU: ' + err.message);
    }
    
    setAnalyzingSMU(false);
  };

  const analyzeFileSMU = (text) => {
    try {
      // Limpiar texto UTF-16
      let cleanText = cleanUTF16HTML(text);
      
      // Detectar si es HTML o CSV
      const isHTML = cleanText.trim().startsWith('<') || cleanText.includes('<html>') || cleanText.includes('<TABLE') || cleanText.includes('<table>');
      let logs = [];
      
      if (isHTML) {
        // Parsear HTML
        const parser = new DOMParser();
        const doc = parser.parseFromString(cleanText, 'text/html');
        const rows = doc.querySelectorAll('tr');
        
        let headers = ['No.', 'Equipment', 'Alarm name', 'Alarm severity', 'Start Time', 'End Time'];
        let headerFound = false;
        
        rows.forEach((row) => {
          const cells = row.querySelectorAll('td, th');
          if (cells.length === 0) return;
          
          // Limpiar espacios UTF-16 en el contenido de las celdas
          const cellValues = Array.from(cells).map(c => {
            let text = c.textContent.trim();
            // Remover espacios entre caracteres individuales si es un patrón UTF-16
            // Detectar patrones como "B L V D" o "M a i n s  F a i l u r e"
            if (text.match(/([A-Z])\s+([A-Z])/g)) {
              text = text.replace(/\s+/g, ' ').trim();
            }
            return text;
          });
          
          // Detectar fila de headers
          if (!headerFound && cellValues.some(v => v.toLowerCase().includes('alarm') || v.toLowerCase().includes('equipment') || v.toLowerCase().includes('severity'))) {
            headers = cellValues.map(v => v.trim());
            headerFound = true;
            return;
          }
          
          // Crear log si ya tenemos headers y no es una fila vacía
          if (headerFound && cellValues.length >= 5 && cellValues[0] !== '' && !isNaN(parseInt(cellValues[0]))) {
            const log = {};
            headers.forEach((h, i) => {
              log[h] = (cellValues[i] || '').trim();
            });
            logs.push(log);
          }
        });
      } else {
        // Parsear CSV
        const lines = text.split('\n').filter(l => l.trim() && !l.startsWith('"Alarm'));
        let headerIdx = lines.findIndex(l => l.includes('Severity') || l.includes('Alarm'));
        if (headerIdx === -1) headerIdx = 0;
        
        const headers = lines[headerIdx].split(',').map(h => h.trim().replace(/"/g, ''));
        
        for (let i = headerIdx + 1; i < lines.length; i++) {
          if (!lines[i].trim()) continue;
          const vals = lines[i].split(',');
          const log = {};
          headers.forEach((h, idx) => {
            log[h] = vals[idx]?.trim().replace(/"/g, '') || '';
          });
          logs.push(log);
        }
      }

      const mainsFails = [];
      const blvds = [];

      logs.forEach((log) => {
        // Normalizar nombres de campos y limpiar espacios UTF-16
        let name = (
          log['Alarm name'] || 
          log['Alarm Name'] || 
          log.Name || 
          log.Alarm || 
          ''
        );
        
        // Normalizar espacios múltiples a uno solo
        name = name.replace(/\s+/g, ' ').trim().toLowerCase();
        
        const ts = (
          log['Start Time'] || 
          log['Last Occurred'] || 
          log.Time || 
          log.Start ||
          ''
        ).trim();
        
        const clearedOn = (
          log['End Time'] || 
          log['Cleared On'] || 
          log.Clear || 
          log.End ||
          ''
        ).trim();
        
        const device = (
          log.Equipment || 
          log.Device || 
          log.Location ||
          ''
        ).trim();
        
        // Mains Failure (debe tener inicio Y fin)
        if (name.includes('mains failure') && ts && clearedOn) {
          mainsFails.push({ log, ts, clearedOn, device });
        }
        
        // Solo BLVD, NO LLVD - Verificación estricta
        // Normalizar para comparación
        const normalizedName = name.replace(/\s+/g, '').toLowerCase();
        
        // Debe ser exactamente "blvd" o contenerlo pero NO "llvd"
        const isBlvd = normalizedName === 'blvd';
        const hasLlvd = normalizedName.includes('llvd');
        
        if (isBlvd && !hasLlvd && ts) {
          blvds.push({ log, ts, device, alarmName: name });
        }
      });

      const autonomies = [];
      const referenciales = []; // Eventos sin BLVD
      
      mainsFails.forEach(mains => {
        const mainsStartTime = new Date(mains.ts).getTime();
        const mainsEndTime = new Date(mains.clearedOn).getTime();
        
        if (!mainsStartTime || !mainsEndTime) return;
        if (mainsEndTime <= mainsStartTime) return;
        
        // Buscar BLVD DENTRO del periodo de Mains Failure
        const blvdDuringMains = blvds.find(b => {
          const bt = new Date(b.ts).getTime();
          return bt && bt >= mainsStartTime && bt <= mainsEndTime;
        });
        
        // Calcular duración del corte Mains
        const mainsDurationMs = mainsEndTime - mainsStartTime;
        const mainsDurMinutes = Math.floor(mainsDurationMs / (1000 * 60));
        const mainsDurSeconds = Math.floor((mainsDurationMs % (1000 * 60)) / 1000);
        const mainsDurHours = Math.floor(mainsDurationMs / (1000 * 60 * 60));
        const mainsDuration = mainsDurHours > 0 
          ? `${mainsDurHours}h ${mainsDurMinutes % 60}m`
          : mainsDurMinutes > 0 
            ? `${mainsDurMinutes}m ${mainsDurSeconds}s` 
            : `${mainsDurSeconds}s`;
        
        if (blvdDuringMains) {
          // EVENTO CONFIRMADO: Tiene BLVD
          const blvdTime = new Date(blvdDuringMains.ts).getTime();
          const diffHours = (blvdTime - mainsStartTime) / (1000 * 60 * 60);
          
          const days = Math.floor(diffHours / 24);
          const hours = Math.floor(diffHours % 24);
          const mins = Math.floor((diffHours % 1) * 60);
          const fmt = days > 0 ? `${days}d ${hours}h ${mins}m` : `${hours}h ${mins}m`;
          
          autonomies.push({
            tipo: 'confirmado',
            mainsTime: mains.ts,
            mainsClearedTime: mains.clearedOn,
            mainsDuration,
            blvdTime: blvdDuringMains.ts,
            hours: diffHours.toFixed(2),
            fmt,
            days,
            hoursOnly: hours,
            mins,
            mainsDevice: mains.device,
            blvdDevice: blvdDuringMains.device
          });
        } else {
          // EVENTO REFERENCIAL: NO tiene BLVD
          // La batería aguantó al menos la duración del corte
          const durationHours = mainsDurationMs / (1000 * 60 * 60);
          const days = Math.floor(durationHours / 24);
          const hours = Math.floor(durationHours % 24);
          const mins = Math.floor((durationHours % 1) * 60);
          const fmt = days > 0 ? `${days}d ${hours}h ${mins}m` : `${hours}h ${mins}m`;
          
          referenciales.push({
            tipo: 'referencial',
            mainsTime: mains.ts,
            mainsClearedTime: mains.clearedOn,
            mainsDuration,
            hours: durationHours.toFixed(2),
            fmt,
            days,
            hoursOnly: hours,
            mins,
            hasBLVD: false,
            blvdTime: '',
            mainsDevice: mains.device,
            blvdDevice: ''
          });
        }
      });

      return {
        totalLogs: logs.length,
        mainsCount: mainsFails.length,
        blvdCount: blvds.length,
        autonomies: autonomies.sort((a, b) => b.hours - a.hours),
        referenciales: referenciales.sort((a, b) => b.hours - a.hours),
        confirmadosCount: autonomies.length,
        referencialesCount: referenciales.length,
        debugInfo: {
          totalMainsWithBothDates: mainsFails.length,
          totalBLVD: blvds.length,
          mainsSample: mainsFails.slice(0, 3).map(m => ({ 
            start: m.ts, 
            end: m.clearedOn,
            device: m.device 
          })),
          blvdSample: blvds.slice(0, 3).map(b => ({ 
            time: b.ts, 
            device: b.device,
            name: b.alarmName 
          })),
          totalLogsProcessed: logs.length,
          sampleLogs: logs.slice(0, 5).map(l => ({
            equipment: l.Equipment || l.Device,
            alarm: l['Alarm name'] || l.Name,
            start: l['Start Time'],
            end: l['End Time']
          }))
        }
      };
    } catch (err) {
      console.error('Error SMU:', err);
      return null;
    }
  };

  // ===================== COMMON FUNCTIONS =====================
  const getFiltered = () => {
    const results = activeTab === 'neteco' ? resultsNetEco : resultsSMU;
    if (!results) return null;
    
    let filtered = [...results.autonomies];
    
    // Para SMU: agregar eventos referenciales si el toggle está activo
    if (activeTab === 'smu' && showReferenciales && results.referenciales) {
      filtered = [...filtered, ...results.referenciales];
    }

    if (dateStart || dateEnd) {
      const start = dateStart ? new Date(dateStart).getTime() : 0;
      const end = dateEnd ? new Date(dateEnd + ' 23:59:59').getTime() : Infinity;
      filtered = filtered.filter(a => {
        const t = new Date(activeTab === 'neteco' ? a.acTime : a.mainsTime).getTime();
        return t >= start && t <= end;
      });
    }

    if (activeTab === 'neteco') {
      if (filterConfidence === 'high') {
        filtered = filtered.filter(a => a.hasBLVD);
      } else if (filterConfidence === 'standard') {
        filtered = filtered.filter(a => !a.hasBLVD);
      }
    }
    
    // Filtro por tipo de evento SMU
    if (activeTab === 'smu' && filterEventType !== 'all') {
      if (filterEventType === 'confirmados') {
        filtered = filtered.filter(a => a.tipo === 'confirmado');
      } else if (filterEventType === 'referenciales') {
        filtered = filtered.filter(a => a.tipo === 'referencial');
      }
    }

    if (filterRange !== 'all') {
      filtered = filtered.filter(a => {
        const h = parseFloat(a.hours);
        switch(filterRange) {
          case '<12': return h < 12;
          case '12-24': return h >= 12 && h < 24;
          case '24-48': return h >= 24 && h < 48;
          case '48-100': return h >= 48 && h < 100;
          case '>100': return h >= 100;
          default: return true;
        }
      });
    }

    if (filterSite !== 'all') {
      filtered = filtered.filter(a => a.siteName === filterSite);
    }

    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      filtered = filtered.filter(a => 
        (a.siteName || '').toLowerCase().includes(term) ||
        (activeTab === 'neteco' ? a.acTime : a.mainsTime).toLowerCase().includes(term)
      );
    }

    switch(sortBy) {
      case 'date-desc':
        filtered.sort((a, b) => new Date(activeTab === 'neteco' ? b.acTime : b.mainsTime).getTime() - new Date(activeTab === 'neteco' ? a.acTime : a.mainsTime).getTime());
        break;
      case 'date-asc':
        filtered.sort((a, b) => new Date(activeTab === 'neteco' ? a.acTime : a.mainsTime).getTime() - new Date(activeTab === 'neteco' ? b.acTime : b.mainsTime).getTime());
        break;
      case 'autonomy-desc':
        filtered.sort((a, b) => parseFloat(b.hours) - parseFloat(a.hours));
        break;
      case 'autonomy-asc':
        filtered.sort((a, b) => parseFloat(a.hours) - parseFloat(b.hours));
        break;
      case 'confidence':
        if (activeTab === 'neteco') {
          filtered.sort((a, b) => (b.hasBLVD ? 1 : 0) - (a.hasBLVD ? 1 : 0));
        }
        break;
    }

    return { ...results, autonomies: filtered };
  };

  const getRangeDistribution = () => {
    const data = getFiltered();
    if (!data) return [];

    const ranges = {
      '<12': 0, '12-24': 0, '24-48': 0, '48-100': 0, '>100': 0
    };

    data.autonomies.forEach(a => {
      const h = parseFloat(a.hours);
      if (h < 12) ranges['<12']++;
      else if (h < 24) ranges['12-24']++;
      else if (h < 48) ranges['24-48']++;
      else if (h < 100) ranges['48-100']++;
      else ranges['>100']++;
    });

    const total = data.autonomies.length;
    return Object.entries(ranges).map(([range, count]) => ({
      range,
      count,
      percent: total > 0 ? ((count / total) * 100).toFixed(0) : 0
    }));
  };

  const exportCSV = () => {
    const data = getFiltered();
    if (!data) return;
    
    let csv = '';
    
    if (activeTab === 'neteco') {
      csv = 'N,Sitio,Autonomía (h),Días,Horas,Min,Formato,BLVD,Inicio AC,Fin AC,Duración Corte,BLVD Hora,Tiempo a BLVD,BLVD a Comm,Pérdida Comm\n';
      data.autonomies.forEach((a, i) => {
        csv += `${i+1},"${a.siteName||'N/A'}",${a.hours},${a.days},${a.hoursOnly},${a.mins},"${a.fmt}",${a.hasBLVD?'Sí':'No'},"${a.acTime}","${a.acClearedTime}","${a.acDuration}","${a.blvdTime}","${a.timeToBlvd}","${a.blvdToComm}","${a.commTime}"\n`;
      });
    } else {
      csv = 'N,Tipo,Sitio,Autonomía (h),Días,Horas,Min,Formato,Inicio Mains,Fin Mains,Duración Corte,BLVD Hora\n';
      data.autonomies.forEach((a, i) => {
        const tipo = a.tipo === 'confirmado' ? 'Confirmado' : 'Referencial';
        const autonomia = a.tipo === 'referencial' ? `≥${a.hours}` : a.hours;
        const formato = a.tipo === 'referencial' ? `≥${a.fmt}` : a.fmt;
        csv += `${i+1},"${tipo}","${a.siteName||'N/A'}",${autonomia},${a.days},${a.hoursOnly},${a.mins},"${formato}","${a.mainsTime}","${a.mainsClearedTime}","${a.mainsDuration}","${a.blvdTime}"\n`;
      });
    }
    
    const blob = new Blob([csv], {type: 'text/csv'});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `autonomias_${activeTab}_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
  };

  const generateReport = () => {
    const data = activeTab === 'neteco' ? resultsNetEco : resultsSMU;
    if (!data || !data.autonomies || data.autonomies.length === 0) {
      alert('No hay datos para generar el reporte');
      return;
    }

    const filtered = getFiltered();
    const distribution = getRangeDistribution();
    
    // Agrupar por sitio
    const bySite = {};
    filtered.autonomies.forEach(a => {
      if (!bySite[a.siteName]) {
        bySite[a.siteName] = [];
      }
      bySite[a.siteName].push(a);
    });
    
    // Calcular estadísticas por sitio
    const siteStats = Object.keys(bySite).map(siteName => {
      const siteAutonomies = bySite[siteName];
      const avgHours = siteAutonomies.reduce((sum, a) => sum + parseFloat(a.hours), 0) / siteAutonomies.length;
      const withBLVD = siteAutonomies.filter(a => activeTab === 'neteco' ? a.hasBLVD : a.tipo === 'confirmado').length;
      const maxAutonomy = Math.max(...siteAutonomies.map(a => parseFloat(a.hours)));
      const minAutonomy = Math.min(...siteAutonomies.map(a => parseFloat(a.hours)));
      
      return {
        siteName,
        count: siteAutonomies.length,
        withBLVD,
        avgHours,
        maxAutonomy,
        minAutonomy,
        pctBLVD: ((withBLVD / siteAutonomies.length) * 100).toFixed(0)
      };
    }).sort((a, b) => b.avgHours - a.avgHours);
    
    const today = new Date().toLocaleDateString('es-PE');
    const systemName = activeTab === 'neteco' ? 'NetEco (Gestor)' : 'SMU (Controladores)';
    
    let report = `# 📊 REPORTE DE ANÁLISIS DE AUTONOMÍAS - ${systemName.toUpperCase()}

**Fecha del análisis:** ${today}  
**Sistema:** ${systemName}  
**Período de análisis:** ${dateStart || 'Inicio'} - ${dateEnd || 'Fin'}

---

## 📈 RESUMEN EJECUTIVO

### Estadísticas Generales

| Métrica | Cantidad |
|---------|----------|
| **Sitios monitoreados** | ${data.sitesCount || 'N/A'} |
| **Total de alarmas procesadas** | ${data.totalLogs || 0} |
`;

    if (activeTab === 'neteco') {
      report += `| **AC Failures detectados** | ${data.acCount || 0} |
| **Communication Abnormal** | ${data.commCount || 0} |
| **BLVD detectados** | ${data.blvdCount || 0} |
`;
    } else {
      report += `| **Mains Failures detectados** | ${data.mainsCount || 0} |
| **BLVD detectados** | ${data.blvdCount || 0} |
| **Eventos confirmados (con BLVD)** | ${data.confirmadosCount || 0} |
| **Eventos referenciales (sin BLVD)** | ${data.referencialesCount || 0} |
`;
    }

    report += `| **Autonomías calculadas** | ${filtered.autonomies.length} |

### Hallazgos Clave

`;

    // Top 3 mejores y peores
    const top3Best = siteStats.slice(0, 3);
    const top3Worst = siteStats.slice(-3).reverse();
    
    report += `- 🏆 **Autonomía máxima registrada:** ${filtered.autonomies[0]?.fmt || 'N/A'} (${filtered.autonomies[0]?.siteName || 'N/A'})
- ⚠️ **Autonomía mínima:** ${filtered.autonomies[filtered.autonomies.length - 1]?.fmt || 'N/A'} (${filtered.autonomies[filtered.autonomies.length - 1]?.siteName || 'N/A'})
- 📊 **Autonomía promedio general:** ${(filtered.autonomies.reduce((sum, a) => sum + parseFloat(a.hours), 0) / filtered.autonomies.length).toFixed(1)} horas

---

## 🏢 ANÁLISIS POR SITIO

### Sitios con Mayor Autonomía Promedio

`;

    top3Best.forEach((site, i) => {
      const medal = ['🥇', '🥈', '🥉'][i];
      report += `
#### ${i + 1}. ${medal} **${site.siteName}** - ${site.avgHours.toFixed(1)} horas
- Eventos: ${site.count}
- Con BLVD: ${site.pctBLVD}%
- Rango: ${site.minAutonomy.toFixed(1)}h - ${site.maxAutonomy.toFixed(1)}h
`;
    });

    report += `

### Sitios Críticos (Menor Autonomía)

`;

    top3Worst.forEach((site, i) => {
      report += `
#### ⚠️ **${site.siteName}** - ${site.avgHours.toFixed(1)} horas promedio
- Eventos: ${site.count}
- Con BLVD: ${site.pctBLVD}%
- **Recomendación:** ${site.avgHours < 2 ? 'Verificar estado de baterías urgentemente' : 'Revisar capacidad de baterías'}
`;
    });

    report += `

### Tabla Completa por Sitio

| Sitio | Eventos | Promedio | Máxima | Mínima | Con BLVD |
|-------|---------|----------|--------|--------|----------|
`;

    siteStats.forEach(site => {
      report += `| ${site.siteName} | ${site.count} | ${site.avgHours.toFixed(1)}h | ${site.maxAutonomy.toFixed(1)}h | ${site.minAutonomy.toFixed(1)}h | ${site.pctBLVD}% |\n`;
    });

    report += `

---

## ⭐ TOP 10 MAYORES AUTONOMÍAS REGISTRADAS

`;

    filtered.autonomies.slice(0, 10).forEach((a, i) => {
      const blvdMark = (activeTab === 'neteco' && a.hasBLVD) || (activeTab === 'smu' && a.tipo === 'confirmado') ? '⭐ CON BLVD' : '';
      report += `
### ${i + 1}. **${a.siteName}** - ${a.fmt} ${blvdMark}
- **Corte:** ${activeTab === 'neteco' ? a.acTime : a.mainsTime} → ${activeTab === 'neteco' ? a.acClearedTime : a.mainsClearedTime}
`;
      if (a.blvdTime) {
        report += `- **BLVD:** ${a.blvdTime}${a.timeToBlvd ? ` (${a.timeToBlvd} desde inicio)` : ''}\n`;
      }
      if (activeTab === 'neteco' && a.commTime) {
        report += `- **Communication:** ${a.commTime}\n`;
      }
      report += `- **Duración del corte:** ${activeTab === 'neteco' ? a.acDuration : a.mainsDuration}\n`;
    });

    report += `

---

## ⚠️ TOP 10 MENORES AUTONOMÍAS (CRÍTICAS)

`;

    filtered.autonomies.slice(-10).reverse().forEach((a, i) => {
      report += `
### ${i + 1}. **${a.siteName}** - ${a.fmt}
- **Corte:** ${activeTab === 'neteco' ? a.acTime : a.mainsTime}
- **Estado:** ${parseFloat(a.hours) < 0.17 ? '🔴 CRÍTICO - Baterías prácticamente sin carga' : parseFloat(a.hours) < 2 ? '🟡 REQUIERE ATENCIÓN' : '🟢 Normal'}
`;
    });

    report += `

**⚠️ ALERTA:** Eventos con autonomías menores a 10 minutos indican:
- Baterías descargadas o dañadas
- Posible falla en sistema de carga
- Pérdida de comunicación inmediata al corte

---

## 📊 DISTRIBUCIÓN DE AUTONOMÍAS

\`\`\`
`;

    distribution.forEach(d => {
      const barLength = Math.round(parseInt(d.count) / 3);
      const bar = '█'.repeat(barLength);
      report += `${d.range.padEnd(20)} ${bar}  ${d.count} eventos (${d.percent}%)\n`;
    });

    report += `\`\`\`

---

## 🎯 RECOMENDACIONES POR PRIORIDAD

### 🔴 PRIORIDAD ALTA (Acción Inmediata)

`;

    // Sitios críticos (< 2 horas)
    const criticalSites = siteStats.filter(s => s.avgHours < 2);
    criticalSites.forEach(site => {
      report += `
#### **${site.siteName}**
- Autonomía promedio: ${site.avgHours.toFixed(1)} horas
- **Acción:** ${site.avgHours < 0.5 ? 'Reemplazo inmediato de baterías' : 'Inspección completa del sistema de baterías'}
- **Plazo:** ${site.avgHours < 0.5 ? 'Urgente' : 'Esta semana'}
`;
    });

    report += `

### 🟡 PRIORIDAD MEDIA (Monitoreo Cercano)

`;

    // Sitios con autonomía entre 2-12 horas
    const mediumSites = siteStats.filter(s => s.avgHours >= 2 && s.avgHours < 12);
    mediumSites.slice(0, 5).forEach(site => {
      report += `
#### **${site.siteName}**
- Autonomía promedio: ${site.avgHours.toFixed(1)} horas
- **Acción:** Evaluación de calidad de energía y sistema de respaldo
- **Plazo:** Este mes
`;
    });

    report += `

### 🟢 PRIORIDAD BAJA (Mantenimiento Preventivo)

`;

    // Sitios con buena autonomía (> 12 horas)
    const goodSites = siteStats.filter(s => s.avgHours >= 12);
    if (goodSites.length > 0) {
      report += `
Sitios con buen desempeño: ${goodSites.map(s => s.siteName).join(', ')}

- **Acción:** Mantenimiento preventivo programado
- **Plazo:** Próximo trimestre
`;
    } else {
      report += `
No hay sitios en esta categoría. Se recomienda revisión general del sistema.
`;
    }

    report += `

---

## 📈 ANÁLISIS DE TENDENCIAS

### Sitios con Mayor Número de Eventos

`;

    const topEventSites = siteStats.sort((a, b) => b.count - a.count).slice(0, 5);
    topEventSites.forEach((site, i) => {
      report += `
${i + 1}. **${site.siteName}** - ${site.count} eventos
   - ${site.pctBLVD}% con BLVD confirmado
   - Autonomía promedio: ${site.avgHours.toFixed(1)} horas
`;
    });

    report += `

### Confiabilidad de Mediciones

| Categoría | Sitios | % del Total |
|-----------|--------|-------------|
`;

    const total = siteStats.length;
    const cat100 = siteStats.filter(s => s.pctBLVD == 100).length;
    const cat80 = siteStats.filter(s => s.pctBLVD >= 80 && s.pctBLVD < 100).length;
    const cat50 = siteStats.filter(s => s.pctBLVD >= 50 && s.pctBLVD < 80).length;
    const catLow = siteStats.filter(s => s.pctBLVD < 50).length;

    report += `| **100% BLVD** (Máxima confiabilidad) | ${cat100} sitios | ${((cat100/total)*100).toFixed(0)}% |
| **>80% BLVD** (Alta confiabilidad) | ${cat80} sitios | ${((cat80/total)*100).toFixed(0)}% |
| **50-80% BLVD** (Confiabilidad media) | ${cat50} sitios | ${((cat50/total)*100).toFixed(0)}% |
| **<50% BLVD** (Baja confiabilidad) | ${catLow} sitios | ${((catLow/total)*100).toFixed(0)}% |

---

## 💡 CONCLUSIONES Y HALLAZGOS CLAVE

### ✅ Aspectos Positivos

`;

    const avgWithBLVD = (siteStats.reduce((sum, s) => sum + parseInt(s.pctBLVD), 0) / siteStats.length).toFixed(0);
    const sitesOver24h = siteStats.filter(s => s.avgHours >= 24).length;

    report += `1. **${avgWithBLVD}% promedio de eventos con BLVD confirmado** - ${avgWithBLVD > 70 ? 'Alta' : avgWithBLVD > 50 ? 'Media' : 'Baja'} confiabilidad en las mediciones
2. **${cat100} sitios con 100% BLVD** - Sistemas funcionando correctamente
3. **${sitesOver24h} sitios superan 24 horas** - ${sitesOver24h > 3 ? 'Excelente' : sitesOver24h > 0 ? 'Buena' : 'Requiere atención'} capacidad de respaldo

### ⚠️ Áreas de Preocupación

`;

    const under12 = distribution.find(d => d.range === '< 12 horas');
    report += `1. **${under12?.percent || 0}% de autonomías < 12 horas** - ${parseInt(under12?.percent || 0) > 70 ? 'Por debajo del estándar ideal de 24h' : 'Dentro de rangos aceptables'}
2. **${criticalSites.length} sitios con autonomías críticas** (<2 horas promedio)
3. **${catLow} sitios con <50% BLVD** - Mediciones menos confiables

### 🎯 Recomendaciones Generales

1. **Programa de reemplazo de baterías** para sitios críticos
2. **Auditoría técnica** en sitios con baja confiabilidad de BLVD
3. **Implementar monitoreo proactivo** para detectar degradación temprana
4. **Establecer meta de 24h de autonomía** como objetivo corporativo
5. **Capacitación técnica** en mantenimiento preventivo de sistemas de energía

---

## 📝 METODOLOGÍA DE ANÁLISIS

### Fuentes de Datos
`;

    if (activeTab === 'neteco') {
      report += `- **AC Failure:** Indica inicio y fin del corte de energía eléctrica
- **Communication Abnormal:** Marca la pérdida de comunicación (generalmente por agotamiento de baterías)
- **BLVD:** Battery Low Voltage Disconnect - descarga crítica de baterías

### Cálculo de Autonomía
\`\`\`
Autonomía = Tiempo desde [AC Failure inicio] hasta [Communication Abnormal]
\`\`\`

Si existe BLVD:
\`\`\`
Autonomía preferencial = Tiempo desde [AC Failure inicio] hasta [BLVD]
\`\`\`
`;
    } else {
      report += `- **Mains Failure:** Indica inicio y fin del corte de energía eléctrica
- **BLVD:** Battery Low Voltage Disconnect - descarga crítica de baterías (del controlador SMU)

### Cálculo de Autonomía

**Eventos Confirmados (con BLVD):**
\`\`\`
Autonomía = Tiempo desde [Mains Failure inicio] hasta [BLVD]
\`\`\`

**Eventos Referenciales (sin BLVD):**
\`\`\`
Autonomía ≥ Duración total del Mains Failure
\`\`\`
`;
    }

    report += `

### Niveles de Confiabilidad
- ⭐⭐⭐⭐⭐ **Alta:** Evento con BLVD confirmado
- ⭐⭐⭐ **Media:** Evento sin BLVD
- ⭐ **Baja:** Autonomías < 10 minutos (posibles falsas alarmas)

---

## 📞 CONTACTO Y SEGUIMIENTO

Para consultas sobre este reporte o solicitar análisis adicionales, contactar al área de Infraestructura y Energía.

**Próxima revisión recomendada:** ${new Date(Date.now() + 30*24*60*60*1000).toLocaleDateString('es-PE')}

---

*Reporte generado automáticamente por el Sistema de Análisis de Autonomías ${systemName}*  
*Fecha de generación: ${today}*
`;

    // Descargar el reporte
    const blob = new Blob([report], { type: 'text/markdown' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Reporte_Autonomias_${activeTab}_${new Date().toISOString().split('T')[0]}.md`;
    link.click();
  };

  const exportJSON = () => {
    const data = getFiltered();
    if (!data) return;
    
    const json = {
      tipo: activeTab.toUpperCase(),
      resumen: activeTab === 'neteco' ? {
        sitios: data.sitesCount || 1,
        totalLogs: data.totalLogs,
        acFailures: data.acCount,
        comunicaciones: data.commCount,
        blvd: data.blvdCount
      } : {
        sitios: data.sitesCount || 1,
        totalLogs: data.totalLogs,
        mainsFailures: data.mainsCount,
        blvd: data.blvdCount,
        eventosConfirmados: currentResults.confirmadosCount || 0,
        eventosReferenciales: currentResults.referencialesCount || 0,
        porcentajeReferenciales: currentResults.mainsCount > 0 
          ? ((currentResults.referencialesCount / currentResults.mainsCount) * 100).toFixed(1) + '%'
          : '0%'
      },
      autonomias: data.autonomies,
      distribucion: getRangeDistribution(),
      fecha: new Date().toISOString()
    };
    
    const blob = new Blob([JSON.stringify(json, null, 2)], {type: 'application/json'});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `autonomias_${activeTab}_${new Date().toISOString().split('T')[0]}.json`;
    link.click();
  };

  const filtered = getFiltered();
  const distribution = getRangeDistribution();
  const uniqueSites = useMemo(() => {
    const results = activeTab === 'neteco' ? resultsNetEco : resultsSMU;
    if (!results) return [];
    return [...new Set(results.autonomies.map(a => a.siteName))].filter(Boolean);
  }, [activeTab, resultsNetEco, resultsSMU]);
  
  // Preparar datos para gráfica temporal individual
  const temporalData = useMemo(() => {
    if (!filtered || filtered.autonomies.length === 0) return [];
    
    // NO agrupar - mostrar cada evento individual con su hora exacta
    return filtered.autonomies.map(a => {
      const fecha = new Date(activeTab === 'neteco' ? a.acTime : a.mainsTime);
      const autonomia = parseFloat(a.hours);
      
      // Formato de fecha con hora para mejor identificación
      const fechaStr = fecha.toLocaleString('es-PE', { 
        day: '2-digit', 
        month: '2-digit', 
        year: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
      
      return {
        fecha: fecha.getTime(),
        fechaStr: fechaStr,
        autonomia: autonomia,
        sitio: a.siteName || 'N/A',
        tipo: activeTab === 'neteco' 
          ? (a.hasBLVD ? 'Alta Confiabilidad' : 'Estándar')
          : (a.tipo === 'confirmado' ? 'Confirmado' : 'Referencial'),
        esReferencial: activeTab === 'smu' && a.tipo === 'referencial',
        esAltaConfiabilidad: activeTab === 'neteco' && a.hasBLVD,
        evento: a
      };
    }).sort((a, b) => a.fecha - b.fecha);
  }, [filtered, activeTab]);
  
  // Preparar datos para superposición NetEco + SMU
  const overlayData = useMemo(() => {
    if (!resultsNetEco || !resultsSMU) return [];
    
    // Agrupar por día
    const groupedByDay = {};
    
    // Procesar eventos de NetEco
    resultsNetEco.autonomies.forEach(a => {
      const fecha = new Date(a.acTime);
      const dayKey = fecha.toLocaleDateString('es-PE', { 
        year: 'numeric', 
        month: '2-digit', 
        day: '2-digit' 
      });
      
      if (!groupedByDay[dayKey]) {
        groupedByDay[dayKey] = {
          fecha: new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()).getTime(),
          fechaStr: fecha.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: '2-digit' }),
          neteco: [],
          smu: []
        };
      }
      
      groupedByDay[dayKey].neteco.push({
        autonomia: parseFloat(a.hours),
        confiable: a.hasBLVD
      });
    });
    
    // Procesar eventos confirmados de SMU
    resultsSMU.autonomies.forEach(a => {
      const fecha = new Date(a.mainsTime);
      const dayKey = fecha.toLocaleDateString('es-PE', { 
        year: 'numeric', 
        month: '2-digit', 
        day: '2-digit' 
      });
      
      if (!groupedByDay[dayKey]) {
        groupedByDay[dayKey] = {
          fecha: new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()).getTime(),
          fechaStr: fecha.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: '2-digit' }),
          neteco: [],
          smu: []
        };
      }
      
      groupedByDay[dayKey].smu.push({
        autonomia: parseFloat(a.hours),
        tipo: a.tipo
      });
    });
    
    // Procesar referenciales si el toggle está activo
    if (showReferenciales && resultsSMU.referenciales) {
      resultsSMU.referenciales.forEach(a => {
        const fecha = new Date(a.mainsTime);
        const dayKey = fecha.toLocaleDateString('es-PE', { 
          year: 'numeric', 
          month: '2-digit', 
          day: '2-digit' 
        });
        
        if (!groupedByDay[dayKey]) {
          groupedByDay[dayKey] = {
            fecha: new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()).getTime(),
            fechaStr: fecha.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: '2-digit' }),
            neteco: [],
            smu: []
          };
        }
        
        groupedByDay[dayKey].smu.push({
          autonomia: parseFloat(a.hours),
          tipo: 'referencial'
        });
      });
    }
    
    // Calcular promedios por día
    return Object.values(groupedByDay).map(day => {
      const necoPromedio = day.neteco.length > 0 
        ? day.neteco.reduce((sum, e) => sum + e.autonomia, 0) / day.neteco.length 
        : null;
      const smuPromedio = day.smu.length > 0 
        ? day.smu.reduce((sum, e) => sum + e.autonomia, 0) / day.smu.length 
        : null;
      
      return {
        fecha: day.fecha,
        fechaStr: day.fechaStr,
        neteco: necoPromedio,
        smu: smuPromedio,
        necoCount: day.neteco.length,
        smuCount: day.smu.length
      };
    }).sort((a, b) => a.fecha - b.fecha);
  }, [resultsNetEco, resultsSMU, showReferenciales]);

  const currentFiles = activeTab === 'neteco' ? filesNetEco : filesSMU;
  const currentResults = activeTab === 'neteco' ? resultsNetEco : resultsSMU;
  const analyzing = activeTab === 'neteco' ? analyzingNetEco : analyzingSMU;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-4">
      <div className="max-w-7xl mx-auto">
        
        {/* Header */}
        <div className="bg-slate-800 rounded-xl shadow-2xl p-6 mb-4 border border-slate-700">
          <div className="flex items-center gap-3">
            <Battery className="text-green-400" size={40} />
            <div>
              <h1 className="text-3xl font-bold text-white">Analizador de Autonomía de Baterías</h1>
              <p className="text-slate-400">NetEco (Gestor) y SMU (Controladores Locales)</p>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="bg-slate-800 rounded-xl shadow-2xl p-2 mb-4 border border-slate-700">
          <div className="flex gap-2">
            <button
              onClick={() => {
                setActiveTab('neteco');
                setDateStart('');
                setDateEnd('');
                setFilterConfidence('all');
                setFilterRange('all');
                setFilterSite('all');
                setSearchTerm('');
                setShowReferenciales(false);
                setFilterEventType('all');
              }}
              className={`flex-1 py-3 px-6 rounded-lg font-bold transition-all ${
                activeTab === 'neteco'
                  ? 'bg-blue-600 text-white shadow-lg'
                  : 'bg-slate-700 text-slate-400 hover:bg-slate-600'
              }`}
            >
              🌐 NetEco (Gestor)
            </button>
            <button
              onClick={() => {
                setActiveTab('smu');
                setDateStart('');
                setDateEnd('');
                setFilterConfidence('all');
                setFilterRange('all');
                setFilterSite('all');
                setSearchTerm('');
                setShowReferenciales(false);
                setFilterEventType('all');
              }}
              className={`flex-1 py-3 px-6 rounded-lg font-bold transition-all ${
                activeTab === 'smu'
                  ? 'bg-purple-600 text-white shadow-lg'
                  : 'bg-slate-700 text-slate-400 hover:bg-slate-600'
              }`}
            >
              ⚡ SMU (Controladores)
            </button>
          </div>
        </div>

        {/* Upload */}
        <div className="bg-slate-800 rounded-xl shadow-2xl p-6 mb-4 border border-slate-700">
          <label className="flex flex-col items-center justify-center w-full h-36 border-2 border-dashed border-slate-600 rounded-xl cursor-pointer hover:border-blue-500 hover:bg-slate-700/50 transition-all">
            <Upload className="text-slate-400 mb-3" size={40} />
            <p className="text-lg text-slate-300 font-semibold mb-1">
              {activeTab === 'neteco' 
                ? 'Subir archivos CSV NetEco' 
                : 'Subir archivos CSV/HTML SMU'}
            </p>
            <p className="text-sm text-slate-500">
              {activeTab === 'neteco'
                ? 'Alarmas: AC Failure, Communication Abnormal, BLVD'
                : 'Alarmas: Mains Failure, BLVD'}
            </p>
            <input
              type="file"
              className="hidden"
              accept={activeTab === 'neteco' ? '.csv,.txt,.log' : '.csv,.txt,.log,.htm,.html'}
              multiple
              onChange={activeTab === 'neteco' ? handleFilesNetEco : handleFilesSMU}
            />
          </label>
          {currentFiles.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {currentFiles.map((f, i) => (
                <div key={i} className="px-3 py-1 bg-slate-700 rounded-full text-sm text-slate-300">
                  📄 {f.name}
                </div>
              ))}
            </div>
          )}
        </div>

        {analyzing && (
          <div className="bg-slate-800 rounded-xl shadow-2xl p-12 text-center border border-slate-700">
            <div className="animate-spin rounded-full h-16 w-16 border-b-4 border-blue-500 mx-auto mb-4"></div>
            <p className="text-xl text-slate-300">Analizando archivos {activeTab.toUpperCase()}...</p>
          </div>
        )}

        {currentResults && !analyzing && (
          <>
            {/* Búsqueda */}
            <div className="bg-slate-800 rounded-xl shadow-2xl p-4 mb-4 border border-slate-700">
              <div className="flex items-center gap-2">
                <Search className="text-blue-400" size={20} />
                <input
                  type="text"
                  placeholder="🔍 Buscar por sitio, fecha..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="flex-1 bg-slate-700 text-white rounded-lg px-4 py-2 border border-slate-600 focus:border-blue-500 outline-none"
                />
              </div>
            </div>

            {/* Filtros */}
            <div className="bg-slate-800 rounded-xl shadow-2xl p-6 mb-4 border border-slate-700">
              <div className="flex items-center gap-2 mb-4">
                <Filter className="text-blue-400" size={24} />
                <h2 className="text-xl font-bold text-white">Filtros Avanzados</h2>
              </div>
              
              {/* Toggle específico para SMU */}
              {activeTab === 'smu' && (
                <div className="mb-4 p-4 bg-blue-900/20 border border-blue-600 rounded-lg">
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showReferenciales}
                      onChange={(e) => setShowReferenciales(e.target.checked)}
                      className="w-5 h-5 accent-blue-500"
                    />
                    <div>
                      <p className="text-white font-semibold">
                        ℹ️ Mostrar cortes AC sin BLVD (eventos referenciales)
                      </p>
                      <p className="text-slate-400 text-xs mt-1">
                        Muestra cortes donde las baterías aguantaron sin descarga crítica
                      </p>
                    </div>
                  </label>
                </div>
              )}
              
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 mb-3">
                <div>
                  <label className="text-slate-400 text-sm block mb-1">📅 Fecha Inicio</label>
                  <input
                    type="date"
                    value={dateStart}
                    onChange={(e) => setDateStart(e.target.value)}
                    className="w-full bg-slate-700 text-white rounded-lg px-3 py-2 border border-slate-600 focus:border-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="text-slate-400 text-sm block mb-1">📅 Fecha Fin</label>
                  <input
                    type="date"
                    value={dateEnd}
                    onChange={(e) => setDateEnd(e.target.value)}
                    className="w-full bg-slate-700 text-white rounded-lg px-3 py-2 border border-slate-600 focus:border-blue-500 outline-none"
                  />
                </div>
                {activeTab === 'neteco' && (
                  <div>
                    <label className="text-slate-400 text-sm block mb-1">⭐ Confiabilidad</label>
                    <select
                      value={filterConfidence}
                      onChange={(e) => setFilterConfidence(e.target.value)}
                      className="w-full bg-slate-700 text-white rounded-lg px-3 py-2 border border-slate-600 focus:border-blue-500 outline-none"
                    >
                      <option value="all">Todas</option>
                      <option value="high">Solo Alta (BLVD)</option>
                      <option value="standard">Solo Estándar</option>
                    </select>
                  </div>
                )}
                {activeTab === 'smu' && showReferenciales && (
                  <div>
                    <label className="text-slate-400 text-sm block mb-1">📋 Tipo de Evento</label>
                    <select
                      value={filterEventType}
                      onChange={(e) => setFilterEventType(e.target.value)}
                      className="w-full bg-slate-700 text-white rounded-lg px-3 py-2 border border-slate-600 focus:border-blue-500 outline-none"
                    >
                      <option value="all">Todos</option>
                      <option value="confirmados">Solo Confirmados (con BLVD)</option>
                      <option value="referenciales">Solo Referenciales (sin BLVD)</option>
                    </select>
                  </div>
                )}
                <div>
                  <label className="text-slate-400 text-sm block mb-1">⏱️ Rango Autonomía</label>
                  <select
                    value={filterRange}
                    onChange={(e) => setFilterRange(e.target.value)}
                    className="w-full bg-slate-700 text-white rounded-lg px-3 py-2 border border-slate-600 focus:border-blue-500 outline-none"
                  >
                    <option value="all">Todas</option>
                    <option value="<12">&lt; 12 horas</option>
                    <option value="12-24">12-24 horas</option>
                    <option value="24-48">24-48 horas</option>
                    <option value="48-100">48-100 horas</option>
                    <option value=">100">&gt; 100 horas</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-400 text-sm block mb-1">🏢 Sitio</label>
                  <select
                    value={filterSite}
                    onChange={(e) => setFilterSite(e.target.value)}
                    className="w-full bg-slate-700 text-white rounded-lg px-3 py-2 border border-slate-600 focus:border-blue-500 outline-none"
                  >
                    <option value="all">Todos</option>
                    {uniqueSites.map(site => (
                      <option key={site} value={site}>{site}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => { 
                    setDateStart(''); 
                    setDateEnd(''); 
                    setFilterConfidence('all');
                    setFilterRange('all');
                    setFilterSite('all');
                    setSearchTerm('');
                    setFilterEventType('all');
                  }}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg font-semibold transition-all"
                >
                  🗑️ Limpiar Todo
                </button>
              </div>
            </div>

            {/* Ordenamiento y Vista */}
            <div className="bg-slate-800 rounded-xl shadow-2xl p-4 mb-4 border border-slate-700">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-400 text-sm block mb-1">📊 Ordenar por</label>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="w-full bg-slate-700 text-white rounded-lg px-3 py-2 border border-slate-600 focus:border-blue-500 outline-none"
                  >
                    <option value="date-desc">📅 Más reciente primero</option>
                    <option value="date-asc">📅 Más antiguo primero</option>
                    <option value="autonomy-desc">⏱️ Mayor autonomía ↓</option>
                    <option value="autonomy-asc">⏱️ Menor autonomía ↑</option>
                    {activeTab === 'neteco' && <option value="confidence">⭐ Alta confiabilidad primero</option>}
                  </select>
                </div>
                <div>
                  <label className="text-slate-400 text-sm block mb-1">👁️ Modo de Vista</label>
                  <select
                    value={viewMode}
                    onChange={(e) => setViewMode(e.target.value)}
                    className="w-full bg-slate-700 text-white rounded-lg px-3 py-2 border border-slate-600 focus:border-blue-500 outline-none"
                  >
                    <option value="detailed">Detallada (Completa)</option>
                    <option value="compact">Compacta</option>
                    <option value="table">Lista (Tabla)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Distribución */}
            {distribution.length > 0 && (
              <div className="bg-slate-800 rounded-xl shadow-2xl p-6 mb-4 border border-slate-700">
                <h2 className="text-xl font-bold text-white mb-4">📊 Distribución de Autonomías</h2>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  {distribution.map((d, i) => (
                    <div key={i} className="bg-slate-700 rounded-lg p-4 text-center">
                      <p className="text-slate-400 text-sm mb-1">{d.range} horas</p>
                      <p className="text-2xl font-bold text-white">{d.count}</p>
                      <p className="text-blue-400 text-sm">({d.percent}%)</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Gráfica Temporal de Autonomía */}
            {filtered && filtered.autonomies.length > 0 && (
              <div className="bg-slate-800 rounded-xl shadow-2xl p-6 mb-4 border border-slate-700">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="text-purple-400" size={24} />
                    <h2 className="text-xl font-bold text-white">📈 Comportamiento de Autonomía en el Tiempo</h2>
                  </div>
                  <div className="flex items-center gap-3">
                    {/* Toggle para superposición */}
                    {resultsNetEco && resultsSMU && (
                      <label className="flex items-center gap-2 cursor-pointer bg-slate-700 px-3 py-2 rounded-lg hover:bg-slate-600 transition-all">
                        <input
                          type="checkbox"
                          checked={overlayCharts}
                          onChange={(e) => setOverlayCharts(e.target.checked)}
                          className="w-4 h-4 accent-purple-500"
                        />
                        <span className="text-slate-300 text-sm font-semibold">
                          🔀 Superponer NetEco + SMU
                        </span>
                      </label>
                    )}
                    <button
                      onClick={() => setShowTemporalChart(!showTemporalChart)}
                      className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-semibold transition-all"
                    >
                      {showTemporalChart ? 'Ocultar' : 'Mostrar'}
                    </button>
                  </div>
                </div>

                {showTemporalChart && (
                  <div>
                    {overlayCharts && resultsNetEco && resultsSMU ? (
                      /* Gráfica Superpuesta */
                      <div>
                        <div className="mb-4 p-3 bg-purple-900/20 border border-purple-600 rounded-lg">
                          <p className="text-purple-300 text-sm">
                            🔀 <strong>Vista Comparativa:</strong> NetEco (Gestor) vs SMU (Controladores) en el mismo timeline
                          </p>
                        </div>
                        <ResponsiveContainer width="100%" height={400}>
                          <LineChart data={overlayData}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                            <XAxis 
                              dataKey="fechaStr" 
                              stroke="#9ca3af" 
                              angle={-45}
                              textAnchor="end"
                              height={80}
                              tick={{ fontSize: 11 }}
                            />
                            <YAxis stroke="#9ca3af" label={{ value: 'Autonomía (horas)', angle: -90, position: 'insideLeft' }} />
                            <Tooltip 
                              contentStyle={{ backgroundColor: '#1e293b', border: '1px solid #475569', borderRadius: '8px' }}
                              formatter={(value, name) => [
                                value ? `${value.toFixed(1)}h` : 'N/A',
                                name.includes('NetEco') ? 'NetEco (Gestor)' : 'SMU (Controladores)'
                              ]}
                            />
                            <Legend />
                            <Line 
                              type="monotone" 
                              dataKey="neteco" 
                              stroke="#3b82f6" 
                              strokeWidth={2} 
                              dot={{ r: 4, fill: '#3b82f6' }}
                              name="NetEco (Gestor)"
                              connectNulls
                            />
                            <Line 
                              type="monotone" 
                              dataKey="smu" 
                              stroke="#a855f7" 
                              strokeWidth={2} 
                              dot={{ r: 4, fill: '#a855f7' }}
                              name="SMU (Controladores)"
                              connectNulls
                            />
                          </LineChart>
                        </ResponsiveContainer>
                        <div className="mt-4 grid grid-cols-2 gap-3">
                          <div className="bg-blue-900/20 border border-blue-600 rounded-lg p-3">
                            <p className="text-blue-400 font-semibold text-sm">🌐 NetEco (Gestor)</p>
                            <p className="text-slate-400 text-xs mt-1">
                              Medición remota - Puede incluir pérdidas de comunicación
                            </p>
                          </div>
                          <div className="bg-purple-900/20 border border-purple-600 rounded-lg p-3">
                            <p className="text-purple-400 font-semibold text-sm">⚡ SMU (Controladores)</p>
                            <p className="text-slate-400 text-xs mt-1">
                              Medición directa local - Mayor precisión
                            </p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      /* Gráfica Individual */
                      <div>
                        <p className="text-slate-400 text-sm mb-4">
                          {activeTab === 'neteco' 
                            ? '🌐 Eventos individuales de autonomía medidos por NetEco (cada punto = un corte de energía)'
                            : '⚡ Eventos individuales de autonomía medidos por SMU (cada punto = un corte de energía)'
                          }
                        </p>
                        <ResponsiveContainer width="100%" height={350}>
                          <LineChart data={temporalData}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                            <XAxis 
                              dataKey="fechaStr" 
                              stroke="#9ca3af"
                              angle={-45}
                              textAnchor="end"
                              height={100}
                              tick={{ fontSize: 10 }}
                              interval="preserveStartEnd"
                            />
                            <YAxis stroke="#9ca3af" label={{ value: 'Autonomía (horas)', angle: -90, position: 'insideLeft' }} />
                            <Tooltip 
                              contentStyle={{ backgroundColor: '#1e293b', border: '1px solid #475569', borderRadius: '8px' }}
                              formatter={(value) => [`${value.toFixed(1)}h`, 'Autonomía']}
                              labelFormatter={(label, payload) => {
                                if (payload && payload[0]) {
                                  const data = payload[0].payload;
                                  return `${label}\nSitio: ${data.sitio}\nTipo: ${data.tipo}`;
                                }
                                return label;
                              }}
                            />
                            <Line 
                              type="monotone" 
                              dataKey="autonomia" 
                              stroke="#10b981" 
                              strokeWidth={3} 
                              dot={(props) => {
                                const { cx, cy, payload } = props;
                                if (activeTab === 'neteco') {
                                  return (
                                    <circle
                                      cx={cx}
                                      cy={cy}
                                      r={payload.esAltaConfiabilidad ? 6 : 4}
                                      fill={payload.esAltaConfiabilidad ? '#10b981' : '#f59e0b'}
                                      stroke="#fff"
                                      strokeWidth={2}
                                    />
                                  );
                                } else {
                                  return (
                                    <circle
                                      cx={cx}
                                      cy={cy}
                                      r={payload.esReferencial ? 5 : 6}
                                      fill={payload.esReferencial ? '#06b6d4' : '#10b981'}
                                      stroke="#fff"
                                      strokeWidth={2}
                                      strokeDasharray={payload.esReferencial ? '2 2' : '0'}
                                    />
                                  );
                                }
                              }}
                            />
                          </LineChart>
                        </ResponsiveContainer>
                        <div className="mt-4 flex gap-3 justify-center flex-wrap">
                          {activeTab === 'neteco' ? (
                            <>
                              <div className="flex items-center gap-2">
                                <div className="w-4 h-4 rounded-full bg-green-500 border-2 border-white"></div>
                                <span className="text-slate-300 text-sm">Alta Confiabilidad (BLVD)</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded-full bg-orange-500 border-2 border-white"></div>
                                <span className="text-slate-300 text-sm">Estándar</span>
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="flex items-center gap-2">
                                <div className="w-4 h-4 rounded-full bg-green-500 border-2 border-white"></div>
                                <span className="text-slate-300 text-sm">Confirmado (con BLVD)</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded-full bg-cyan-500 border-2 border-white" style={{borderStyle: 'dashed'}}></div>
                                <span className="text-slate-300 text-sm">Referencial (sin BLVD)</span>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Stats */}
            {activeTab === 'neteco' ? (
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
                <div className="bg-gradient-to-br from-purple-600 to-purple-700 rounded-xl p-4 text-white shadow-xl">
                  <p className="text-xs opacity-90 mb-1">Sitios</p>
                  <p className="text-2xl font-bold">{currentResults.sitesCount || 1}</p>
                </div>
                <div className="bg-gradient-to-br from-blue-600 to-blue-700 rounded-xl p-4 text-white shadow-xl">
                  <p className="text-xs opacity-90 mb-1">Logs</p>
                  <p className="text-2xl font-bold">{currentResults.totalLogs}</p>
                </div>
                <div className="bg-gradient-to-br from-red-600 to-red-700 rounded-xl p-4 text-white shadow-xl">
                  <p className="text-xs opacity-90 mb-1">AC Fail</p>
                  <p className="text-2xl font-bold">{currentResults.acCount}</p>
                </div>
                <div className="bg-gradient-to-br from-orange-600 to-orange-700 rounded-xl p-4 text-white shadow-xl">
                  <p className="text-xs opacity-90 mb-1">Pérdida Com</p>
                  <p className="text-2xl font-bold">{currentResults.commCount}</p>
                </div>
                <div className="bg-gradient-to-br from-green-600 to-green-700 rounded-xl p-4 text-white shadow-xl">
                  <p className="text-xs opacity-90 mb-1">BLVD</p>
                  <p className="text-2xl font-bold">{currentResults.blvdCount}</p>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 md:grid-cols-6 gap-3 mb-4">
                  <div className="bg-gradient-to-br from-purple-600 to-purple-700 rounded-xl p-4 text-white shadow-xl">
                    <p className="text-xs opacity-90 mb-1">Sitios</p>
                    <p className="text-2xl font-bold">{currentResults.sitesCount || 1}</p>
                  </div>
                  <div className="bg-gradient-to-br from-blue-600 to-blue-700 rounded-xl p-4 text-white shadow-xl">
                    <p className="text-xs opacity-90 mb-1">Logs</p>
                    <p className="text-2xl font-bold">{currentResults.totalLogs}</p>
                  </div>
                  <div className="bg-gradient-to-br from-red-600 to-red-700 rounded-xl p-4 text-white shadow-xl">
                    <p className="text-xs opacity-90 mb-1">Mains Fail</p>
                    <p className="text-2xl font-bold">{currentResults.mainsCount}</p>
                  </div>
                  <div className="bg-gradient-to-br from-green-600 to-green-700 rounded-xl p-4 text-white shadow-xl">
                    <p className="text-xs opacity-90 mb-1">BLVD</p>
                    <p className="text-2xl font-bold">{currentResults.blvdCount}</p>
                  </div>
                  <div className="bg-gradient-to-br from-emerald-600 to-emerald-700 rounded-xl p-4 text-white shadow-xl">
                    <p className="text-xs opacity-90 mb-1">✅ Confirmados</p>
                    <p className="text-2xl font-bold">{currentResults.confirmadosCount || 0}</p>
                  </div>
                  <div className="bg-gradient-to-br from-cyan-600 to-cyan-700 rounded-xl p-4 text-white shadow-xl">
                    <p className="text-xs opacity-90 mb-1">ℹ️ Referenciales</p>
                    <p className="text-2xl font-bold">{currentResults.referencialesCount || 0}</p>
                  </div>
                </div>
                
                {/* Debug Info para SMU */}
                {currentResults.debugInfo && (
                  <div className="bg-slate-700 border border-slate-600 rounded-xl p-4 mb-4">
                    <p className="text-slate-300 font-bold mb-3">ℹ️ Información de Análisis SMU:</p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="text-sm text-slate-300">
                        <p className="font-semibold mb-2">📊 Estadísticas:</p>
                        <p>• Logs totales procesados: <strong>{currentResults.debugInfo.totalLogsProcessed}</strong></p>
                        <p>• Mains Failure detectados: <strong>{currentResults.debugInfo.totalMainsWithBothDates}</strong></p>
                        <p>• BLVD detectados: <strong>{currentResults.debugInfo.totalBLVD}</strong></p>
                        <p>• Autonomías calculadas: <strong>{currentResults.autonomies.length}</strong></p>
                      </div>
                      
                      {currentResults.debugInfo.blvdSample.length > 0 && (
                        <div className="text-sm text-green-300">
                          <p className="font-semibold mb-2">✅ BLVD Detectados:</p>
                          {currentResults.debugInfo.blvdSample.map((b, i) => (
                            <p key={i} className="text-xs">• {b.time} - {b.device}</p>
                          ))}
                        </div>
                      )}
                      
                      {currentResults.debugInfo.mainsSample.length > 0 && (
                        <div className="text-sm text-red-300">
                          <p className="font-semibold mb-2">🔌 Mains Failure Detectados:</p>
                          {currentResults.debugInfo.mainsSample.map((m, i) => (
                            <p key={i} className="text-xs">• {m.start} → {m.end}</p>
                          ))}
                        </div>
                      )}
                    </div>
                    
                    {currentResults.autonomies.length === 0 && (
                      <div className="mt-4 p-3 bg-yellow-900/30 border border-yellow-600 rounded-lg">
                        <p className="text-yellow-300 font-semibold mb-2">⚠️ No se calcularon autonomías:</p>
                        {currentResults.debugInfo.totalMainsWithBothDates === 0 && (
                          <p className="text-sm text-yellow-200">• No se encontraron eventos de "Mains Failure" con fecha de inicio y fin.</p>
                        )}
                        {currentResults.debugInfo.totalBLVD === 0 && (
                          <p className="text-sm text-yellow-200">• No se encontraron eventos de "BLVD" (nota: LLVD no cuenta).</p>
                        )}
                        {currentResults.debugInfo.totalMainsWithBothDates > 0 && currentResults.debugInfo.totalBLVD > 0 && (
                          <p className="text-sm text-yellow-200">• Los eventos de BLVD detectados no coinciden temporalmente con ningún Mains Failure.</p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* Summary */}
            {filtered && (
              <div className="bg-slate-800 rounded-xl shadow-2xl p-6 mb-4 border border-slate-700">
                <h2 className="text-xl font-bold text-white mb-4">📊 Estadísticas</h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-slate-700 rounded-lg p-4">
                    <p className="text-slate-400 text-sm mb-1">Promedio</p>
                    <p className="text-2xl font-bold text-blue-400">
                      {filtered.autonomies.length > 0
                        ? (() => {
                            const avg = filtered.autonomies.reduce((s, a) => s + parseFloat(a.hours), 0) / filtered.autonomies.length;
                            const d = Math.floor(avg / 24);
                            const h = Math.floor(avg % 24);
                            return d > 0 ? `${d}d ${h}h` : `${h}h`;
                          })()
                        : '0h'}
                    </p>
                  </div>
                  <div className="bg-slate-700 rounded-lg p-4">
                    <p className="text-slate-400 text-sm mb-1">Máxima</p>
                    <p className="text-2xl font-bold text-green-400">
                      {filtered.autonomies.length > 0
                        ? (() => {
                            const max = Math.max(...filtered.autonomies.map(a => parseFloat(a.hours)));
                            const d = Math.floor(max / 24);
                            const h = Math.floor(max % 24);
                            return d > 0 ? `${d}d ${h}h` : `${h}h`;
                          })()
                        : '0h'}
                    </p>
                  </div>
                  <div className="bg-slate-700 rounded-lg p-4">
                    <p className="text-slate-400 text-sm mb-1">Mínima</p>
                    <p className="text-2xl font-bold text-orange-400">
                      {filtered.autonomies.length > 0
                        ? (() => {
                            const min = Math.min(...filtered.autonomies.map(a => parseFloat(a.hours)));
                            const d = Math.floor(min / 24);
                            const h = Math.floor(min % 24);
                            return d > 0 ? `${d}d ${h}h` : `${h}h`;
                          })()
                        : '0h'}
                    </p>
                  </div>
                </div>
                {activeTab === 'neteco' && (
                  <div className="mt-4 p-3 bg-blue-900/30 border border-blue-700 rounded-lg">
                    <p className="text-blue-300 text-sm">
                      <strong>Alta Confiabilidad:</strong> {filtered.autonomies.filter(a => a.hasBLVD).length} de {filtered.autonomies.length} eventos
                      {filtered.autonomies.length > 0 && (
                        <span className="ml-2">
                          ({((filtered.autonomies.filter(a => a.hasBLVD).length / filtered.autonomies.length) * 100).toFixed(1)}%)
                        </span>
                      )}
                    </p>
                  </div>
                )}
                {activeTab === 'smu' && (
                  <div className="mt-4 p-3 bg-green-900/30 border border-green-700 rounded-lg">
                    <p className="text-green-300 text-sm">
                      <strong>💡 SMU:</strong> Todas las autonomías tienen BLVD (confiabilidad 100% desde controlador)
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Autonomies List */}
            {filtered && (
              <div className="bg-slate-800 rounded-xl shadow-2xl p-6 border border-slate-700">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-xl font-bold text-white">⚡ Autonomías ({filtered.autonomies.length})</h2>
                  <div className="flex gap-2">
                    <button
                      onClick={exportCSV}
                      className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg font-semibold transition-all shadow-lg"
                    >
                      <Download size={18} />
                      CSV
                    </button>
                    <button
                      onClick={exportJSON}
                      className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold transition-all shadow-lg"
                    >
                      <Download size={18} />
                      JSON
                    </button>
                    <button
                      onClick={generateReport}
                      className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-semibold transition-all shadow-lg"
                    >
                      <Download size={18} />
                      📊 Reporte Completo
                    </button>
                  </div>
                </div>

                {filtered.autonomies.length === 0 ? (
                  <div className="text-center py-12">
                    <AlertCircle className="mx-auto mb-4 text-slate-500" size={64} />
                    <p className="text-slate-400 text-lg">No hay autonomías con los filtros aplicados</p>
                  </div>
                ) : viewMode === 'table' ? (
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead className="bg-slate-700">
                        <tr>
                          <th className="px-3 py-2 text-left text-slate-300 text-sm">#</th>
                          {activeTab === 'smu' && showReferenciales && <th className="px-3 py-2 text-left text-slate-300 text-sm">Tipo</th>}
                          <th className="px-3 py-2 text-left text-slate-300 text-sm">Sitio</th>
                          <th className="px-3 py-2 text-left text-slate-300 text-sm">Autonomía</th>
                          {activeTab === 'neteco' && <th className="px-3 py-2 text-left text-slate-300 text-sm">BLVD</th>}
                          <th className="px-3 py-2 text-left text-slate-300 text-sm">Inicio {activeTab === 'neteco' ? 'AC' : 'Mains'}</th>
                          <th className="px-3 py-2 text-left text-slate-300 text-sm">{activeTab === 'neteco' ? 'Pérdida Comm' : 'BLVD'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.autonomies.map((a, i) => (
                          <tr key={i} className="border-t border-slate-600 hover:bg-slate-700/50">
                            <td className="px-3 py-2 text-white text-sm">#{i+1}</td>
                            {activeTab === 'smu' && showReferenciales && (
                              <td className="px-3 py-2 text-xs">
                                {a.tipo === 'confirmado' ? (
                                  <span className="px-2 py-1 bg-green-600 text-white rounded">✓</span>
                                ) : (
                                  <span className="px-2 py-1 bg-cyan-600 text-white rounded">ℹ️</span>
                                )}
                              </td>
                            )}
                            <td className="px-3 py-2 text-white text-sm font-semibold">{a.siteName}</td>
                            <td className="px-3 py-2 text-blue-400 text-sm font-bold">
                              {activeTab === 'smu' && a.tipo === 'referencial' ? `≥ ${a.fmt}` : a.fmt}
                            </td>
                            {activeTab === 'neteco' && <td className="px-3 py-2 text-sm">{a.hasBLVD ? '✓' : '—'}</td>}
                            <td className="px-3 py-2 text-slate-300 text-xs">{activeTab === 'neteco' ? a.acTime : a.mainsTime}</td>
                            <td className="px-3 py-2 text-slate-300 text-xs">{activeTab === 'neteco' ? a.commTime : (a.blvdTime || '—')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : viewMode === 'compact' ? (
                  <div className="space-y-2 max-h-[500px] overflow-y-auto pr-2">
                    {filtered.autonomies.map((a, i) => (
                      <div
                        key={i}
                        className={`rounded-lg p-3 border flex items-center justify-between ${
                          activeTab === 'smu'
                            ? (a.tipo === 'confirmado' 
                                ? 'bg-green-900/30 border-green-500' 
                                : 'bg-cyan-900/30 border-cyan-500')
                            : (a.hasBLVD
                                ? 'bg-green-900/30 border-green-500'
                                : 'bg-slate-700/50 border-slate-600')
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-white font-bold">#{i + 1}</span>
                          {a.siteName && <span className="px-2 py-1 bg-purple-600 text-white rounded text-xs">{a.siteName}</span>}
                          {activeTab === 'neteco' && a.hasBLVD && <span className="px-2 py-1 bg-green-600 text-white rounded text-xs">✓ BLVD</span>}
                          {activeTab === 'smu' && a.tipo === 'confirmado' && <span className="px-2 py-1 bg-green-600 text-white rounded text-xs">✓ BLVD</span>}
                          {activeTab === 'smu' && a.tipo === 'referencial' && <span className="px-2 py-1 bg-cyan-600 text-white rounded text-xs">ℹ️ REF</span>}
                          <span className="text-slate-400 text-sm">{activeTab === 'neteco' ? a.acTime : a.mainsTime}</span>
                        </div>
                        <div className="px-3 py-1 bg-blue-600 text-white rounded-full font-bold text-sm">
                          {activeTab === 'smu' && a.tipo === 'referencial' ? `≥ ${a.fmt}` : a.fmt}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-4 max-h-[600px] overflow-y-auto pr-2">
                    {filtered.autonomies.map((a, i) => (
                      <div
                        key={i}
                        className={`rounded-xl p-5 border-2 transition-all ${
                          activeTab === 'smu' 
                            ? (a.tipo === 'confirmado' 
                                ? 'bg-green-900/30 border-green-500' 
                                : 'bg-cyan-900/30 border-cyan-500')
                            : (a.hasBLVD
                                ? 'bg-green-900/30 border-green-500'
                                : 'bg-slate-700/50 border-slate-600')
                        }`}
                      >
                        <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-600">
                          <div className="flex items-center gap-2">
                            <span className="text-2xl font-bold text-white">
                              📍 {activeTab === 'smu' && a.tipo === 'referencial' ? 'Evento Ref' : 'Evento'} #{i + 1}
                            </span>
                            {a.siteName && (
                              <span className="px-3 py-1 bg-purple-600 text-white rounded-full text-sm font-bold">
                                {a.siteName}
                              </span>
                            )}
                            {activeTab === 'smu' && a.tipo === 'confirmado' && (
                              <span className="px-3 py-1 bg-green-600 text-white rounded-full text-sm font-bold">
                                ⚡ AUTONOMÍA CONFIRMADA
                              </span>
                            )}
                            {activeTab === 'smu' && a.tipo === 'referencial' && (
                              <span className="px-3 py-1 bg-cyan-600 text-white rounded-full text-sm font-bold">
                                ℹ️ SIN BLVD - AUTONOMÍA SUFICIENTE
                              </span>
                            )}
                            {activeTab === 'neteco' && a.hasBLVD && (
                              <span className="px-3 py-1 bg-green-600 text-white rounded-full text-sm font-bold">
                                ⭐ Alta Confiabilidad
                              </span>
                            )}
                          </div>
                          <div className="px-5 py-2 bg-blue-600 text-white rounded-full font-bold text-lg shadow-lg">
                            {activeTab === 'smu' && a.tipo === 'referencial' ? `≥ ${a.fmt}` : a.fmt}
                          </div>
                        </div>

                        <div className="mb-4 p-3 bg-slate-800/50 rounded-lg">
                          <div className="flex items-center gap-2 text-xs text-slate-400 mb-2">
                            <span>{activeTab === 'neteco' ? 'AC' : 'Mains'}</span>
                            <div className="flex-1 h-2 bg-gradient-to-r from-red-500 via-yellow-500 to-green-500 rounded-full relative">
                              {(activeTab === 'smu' && a.tipo === 'confirmado') || (activeTab === 'neteco' && a.hasBLVD) ? (
                                <div 
                                  className="absolute top-1/2 -translate-y-1/2 w-3 h-3 bg-white rounded-full border-2 border-yellow-400"
                                  style={{ left: '90%' }}
                                  title="BLVD"
                                ></div>
                              ) : null}
                            </div>
                            <span>{activeTab === 'neteco' ? '📡' : (a.tipo === 'referencial' ? '🔚' : '⚡')}</span>
                          </div>
                          <p className="text-center text-slate-400 text-xs">
                            {activeTab === 'smu' && a.tipo === 'referencial' 
                              ? `|━━━━━━━━ Aguantó al menos ${a.fmt} ━━━━━━━━|`
                              : `|━━━━━━━━ ${a.fmt} autonomía ━━━━━━━━|`
                            }
                          </p>
                        </div>

                        <div className="space-y-3">
                          {/* Corte de energía */}
                          <div className="bg-slate-800/70 rounded-lg p-4">
                            <p className="text-red-400 font-bold mb-2 flex items-center gap-2">
                              🔌 CORTE DE ENERGÍA ({activeTab === 'neteco' ? 'AC Failure' : 'Mains Failure'})
                            </p>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-sm">
                              <div>
                                <p className="text-slate-400">Inicio:</p>
                                <p className="text-white font-mono">{activeTab === 'neteco' ? a.acTime : a.mainsTime}</p>
                              </div>
                              <div>
                                <p className="text-slate-400">Fin:</p>
                                <p className="text-white font-mono">{activeTab === 'neteco' ? a.acClearedTime : a.mainsClearedTime}</p>
                              </div>
                              <div>
                                <p className="text-slate-400">Duración:</p>
                                <p className="text-yellow-400 font-bold">{activeTab === 'neteco' ? a.acDuration : a.mainsDuration}</p>
                              </div>
                            </div>
                          </div>

                          {/* BLVD - Solo para confirmados o NetEco con BLVD */}
                          {((activeTab === 'smu' && a.tipo === 'confirmado') || (activeTab === 'neteco' && a.blvdTime)) && (
                            <div className="bg-green-900/40 rounded-lg p-4 border border-green-600">
                              <p className="text-green-400 font-bold mb-2 flex items-center gap-2">
                                ⚡ BLVD DETECTADO {activeTab === 'smu' && '(Controlador)'}
                              </p>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                                <div>
                                  <p className="text-slate-400">Hora BLVD:</p>
                                  <p className="text-white font-mono">{a.blvdTime}</p>
                                </div>
                                {activeTab === 'neteco' && a.timeToBlvd && (
                                  <div>
                                    <p className="text-slate-400">Tiempo desde inicio AC:</p>
                                    <p className="text-yellow-400 font-bold">{a.timeToBlvd}</p>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                          
                          {/* Mensaje para referenciales SMU */}
                          {activeTab === 'smu' && a.tipo === 'referencial' && (
                            <div className="bg-cyan-900/40 rounded-lg p-4 border border-cyan-600">
                              <p className="text-cyan-400 font-bold mb-2 flex items-center gap-2">
                                ℹ️ SIN BLVD - EVENTO REFERENCIAL
                              </p>
                              <div className="text-sm text-cyan-200">
                                <p>⚠️ No se detectó descarga crítica (BLVD) durante este corte</p>
                                <p className="mt-2">✅ Las baterías aguantaron al menos <strong>{a.fmt}</strong> sin entrar en BLVD</p>
                                <p className="mt-2 text-xs text-cyan-300">💡 Esto indica que la capacidad de las baterías fue suficiente para este corte</p>
                              </div>
                            </div>
                          )}

                          {/* Communication (solo NetEco) */}
                          {activeTab === 'neteco' && (
                            <div className="bg-slate-800/70 rounded-lg p-4">
                              <p className="text-orange-400 font-bold mb-2 flex items-center gap-2">
                                📡 PÉRDIDA DE COMUNICACIÓN
                              </p>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                                <div>
                                  <p className="text-slate-400">Hora:</p>
                                  <p className="text-white font-mono">{a.commTime}</p>
                                </div>
                                <div>
                                  <p className="text-slate-400">Tiempo desde inicio AC:</p>
                                  <p className="text-blue-400 font-bold">{a.fmt}</p>
                                </div>
                              </div>
                            </div>
                          )}

                          {/* Resumen */}
                          <div className={`rounded-lg p-4 border ${
                            activeTab === 'smu' && a.tipo === 'referencial'
                              ? 'bg-cyan-900/40 border-cyan-600'
                              : 'bg-blue-900/40 border-blue-600'
                          }`}>
                            {activeTab === 'smu' && a.tipo === 'referencial' ? (
                              <>
                                <p className="text-cyan-300 font-bold text-center text-lg">
                                  ⏱️ CAPACIDAD SUFICIENTE: ≥ {a.fmt} ({a.hours} horas)
                                </p>
                                <p className="text-cyan-200 text-sm text-center mt-2">
                                  ℹ️ Sin descarga crítica - Autonomía real mayor o igual
                                </p>
                              </>
                            ) : (
                              <>
                                <p className="text-blue-300 font-bold text-center text-lg">
                                  ⏱️ AUTONOMÍA TOTAL: {a.fmt} ({a.hours} horas)
                                </p>
                                {activeTab === 'smu' && a.tipo === 'confirmado' && (
                                  <p className="text-green-300 text-sm text-center mt-2">
                                    ✓ Medición directa del controlador SMU
                                  </p>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}