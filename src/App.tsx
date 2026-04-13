import React, { useState, useEffect, useRef } from "react";
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import { Search, MapPin, FileText, Navigation, Loader2, Plus, X, CheckCircle2, AlertCircle, Pencil, Upload, FileJson, FileSpreadsheet, Maximize, Trash2, Download, Star, ArrowUpDown } from "lucide-react";
import * as XLSX from "xlsx";


console.log("App rendering...");

// Fix for Leaflet default icon issues using CDN URLs
// --- CUSTOMIZAÇÃO DE ÍCONES ---
// Se quiser mudar o ícone do marcador no mapa, altere as URLs abaixo.
const DefaultIcon = L.icon({
    iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
    shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
    iconSize: [25, 41],
    iconAnchor: [12, 41]
});

L.Marker.prototype.options.icon = DefaultIcon;

interface Provider {
  id: number;
  name: string;
  type: string;
  document: string;
  contact: string;
  service: string;
  address: string;
  latitude: number;
  longitude: number;
  radius: number;
  status: string;
  rating?: number;
}

// Component to listen for map events
function ChangeView({ center, zoom }: { center: [number, number]; zoom: number }) {
  const map = useMap();
  useEffect(() => {
    map.setView(center, zoom);
  }, [center, zoom, map]);
  return null;
}

function MapEvents({ onMove, onZoom }: { onMove: (lat: number, lng: number) => void; onZoom: (zoom: number) => void }) {
  useMapEvents({
    moveend: (e) => {
      const center = e.target.getCenter();
      onMove(center.lat, center.lng);
    },
    zoomend: (e) => {
      onZoom(e.target.getZoom());
    }
  });
  return null;
}

function FitBounds({ trigger, providers }: { trigger: number; providers: Provider[] }) {
  const map = useMap();
  useEffect(() => {
    if (trigger > 0) {
      const valid = providers.filter(p => p.latitude !== 0 && !isNaN(p.latitude));
      if (valid.length > 0) {
        const bounds = L.latLngBounds(valid.map(p => [p.latitude, p.longitude]));
        map.fitBounds(bounds, { padding: [50, 50] });
      }
    }
  }, [trigger]);
  return null;
}

export default function App() {
  console.log("App component rendering...");
  const [searchQuery, setSearchQuery] = useState("");
  const [providers, setProviders] = useState<Provider[]>([]);
  const [allProviders, setAllProviders] = useState<Provider[]>([]);
  const [mapCenter, setMapCenter] = useState<[number, number]>([-23.5505, -46.6333]); // São Paulo default
  const [zoom, setZoom] = useState(13);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  // Registration/Edit Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isTableOpen, setIsTableOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [isRetryingAll, setIsRetryingAll] = useState(false);
  const [retryProgress, setRetryProgress] = useState({ current: 0, total: 0 });
  const [tableSearch, setTableSearch] = useState("");
  const [showAllInSidebar, setShowAllInSidebar] = useState(false);
  const [searchRadius, setSearchRadius] = useState(150);
  const [sortBy, setSortBy] = useState<'rating-desc' | 'rating-asc' | 'name' | null>('rating-desc');
  const [editingProviderId, setEditingProviderId] = useState<number | null>(null);
  const [newProvider, setNewProvider] = useState({
    name: "",
    type: "F",
    document: "",
    contact: "",
    service: "",
    address: "",
    latitude: 0,
    longitude: 0,
    radius: 10,
    status: "Ativo",
    rating: 0
  });
  const [isRegistering, setIsRegistering] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isElectron, setIsElectron] = useState(false);
  const [logs, setLogs] = useState<{ id: number; message: string; type: 'info' | 'success' | 'error' | 'warning'; timestamp: string }[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [fitTrigger, setFitTrigger] = useState(0);

  const addLog = (message: string, type: 'info' | 'success' | 'error' | 'warning' = 'info') => {
    const newLog = {
      id: Date.now() + Math.random(),
      message,
      type,
      timestamp: new Date().toLocaleTimeString()
    };
    setLogs(prev => [newLog, ...prev].slice(0, 50)); // Keep last 50 logs
  };

  useEffect(() => {
    // Detect if running in Electron
    const userAgent = navigator.userAgent.toLowerCase();
    if (userAgent.indexOf(' electron/') > -1) {
      setIsElectron(true);
    }
  }, []);

  const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371; // Raio da Terra em km
    const dLat = (lat2 - lat1) * (Math.PI / 180);
    const dLon = (lon2 - lon1) * (Math.PI / 180);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * (Math.PI / 180)) *
        Math.cos(lat2 * (Math.PI / 180)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };

  // Sync providers based on map center and allProviders
  useEffect(() => {
    const activeProviders = allProviders.filter(p => p.status === 'Ativo');
    let filtered = activeProviders.filter(p => {
      // If latitude/longitude is 0, it won't show on map anyway
      if (!p.latitude || isNaN(p.latitude) || p.latitude === 0) return false;
      
      const distance = calculateDistance(mapCenter[0], mapCenter[1], p.latitude, p.longitude);
      // Filtra prestadores dentro do raio de pesquisa definido pelo usuário
      return distance <= searchRadius;
    });

    // Sorting logic
    if (sortBy === 'rating-desc') {
      filtered.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    } else if (sortBy === 'rating-asc') {
      filtered.sort((a, b) => (a.rating || 0) - (b.rating || 0));
    } else if (sortBy === 'name') {
      filtered.sort((a, b) => a.name.localeCompare(b.name));
    }

    setProviders(filtered);
  }, [allProviders, mapCenter, searchRadius, sortBy]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;

    setLoading(true);
    setError(null);
    addLog(`Iniciando busca por: "${searchQuery}"`, 'info');

    try {
      // Nominatim Geocoding API com parâmetros de identificação
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(searchQuery)}&addressdetails=1&limit=1`,
        {
          headers: {
            'Accept-Language': 'pt-BR'
          }
        }
      );
      
      if (!response.ok) {
        throw new Error(`Servidor de mapas respondeu com erro: ${response.status}`);
      }

      const data = await response.json();

      if (data && data.length > 0) {
        const { lat, lon, display_name } = data[0];
        const newLat = parseFloat(lat);
        const newLng = parseFloat(lon);
        
        addLog(`Localização encontrada: ${display_name}`, 'success');
        setMapCenter([newLat, newLng]);
        setZoom(13);
      } else {
        addLog(`Endereço não encontrado: "${searchQuery}". Tente ser mais específico (Cidade, Estado).`, 'warning');
        setError("Localização não encontrada.");
      }
    } catch (err) {
      console.error(err);
      const msg = err instanceof Error ? err.message : 'Erro de conexão';
      addLog(`Erro na busca: ${msg}. Verifique sua internet ou tente novamente em instantes.`, 'error');
      setError(`Erro na busca: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  const openEditModal = (provider: Provider) => {
    setEditingProviderId(provider.id);
    setNewProvider({
      name: provider.name,
      type: provider.type || "F",
      document: provider.document || "",
      contact: provider.contact || "",
      service: provider.service,
      address: provider.address,
      latitude: provider.latitude,
      longitude: provider.longitude,
      radius: provider.radius,
      status: provider.status,
      rating: provider.rating || 0
    });
    setIsModalOpen(true);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsRegistering(true);
    
    try {
      addLog(`Iniciando salvamento de: ${newProvider.name}`, 'info');
      let latitude = newProvider.latitude;
      let longitude = newProvider.longitude;

      // Se as coordenadas forem 0, tentamos geocodificar pelo endereço
      if (latitude === 0 && longitude === 0) {
        addLog(`Geocodificando endereço: ${newProvider.address}`, 'info');
        const geoResponse = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(newProvider.address)}`
        );
        const geoData = await geoResponse.json();

        if (geoData && geoData.length > 0) {
          latitude = parseFloat(geoData[0].lat);
          longitude = parseFloat(geoData[0].lon);
          addLog(`Coordenadas obtidas: ${latitude}, ${longitude}`, 'success');
        } else {
          addLog(`Falha ao geocodificar endereço: ${newProvider.address}`, 'error');
          alert("Endereço não encontrado e coordenadas não informadas.");
          setIsRegistering(false);
          return;
        }
      }

      let updatedAllProviders: Provider[];

      if (editingProviderId) {
        updatedAllProviders = allProviders.map(p => 
          p.id === editingProviderId 
            ? { ...newProvider, id: editingProviderId, latitude, longitude } 
            : p
        );
        addLog(`Colaborador "${newProvider.name}" atualizado com sucesso.`, 'success');
      } else {
        const newId = allProviders.length > 0 ? Math.max(...allProviders.map(p => p.id)) + 1 : 1;
        const providerToAdd = { ...newProvider, id: newId, latitude, longitude };
        updatedAllProviders = [...allProviders, providerToAdd];
        addLog(`Novo colaborador "${newProvider.name}" cadastrado com sucesso.`, 'success');
      }

      setAllProviders(updatedAllProviders);
      localStorage.setItem("geoservice_providers", JSON.stringify(updatedAllProviders));

      setIsModalOpen(false);
      setEditingProviderId(null);
      setNewProvider({ 
        name: "", 
        type: "F", 
        document: "",
        contact: "", 
        service: "", 
        address: "", 
        latitude: 0, 
        longitude: 0, 
        radius: 10, 
        status: "Ativo",
        rating: 0
      });
    } catch (err) {
      console.error(err);
      alert("Erro ao salvar dados localmente.");
    } finally {
      setIsRegistering(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsImporting(true);
    setError(null);
    addLog(`Iniciando importação do arquivo: ${file.name}`, 'info');

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target?.result;
        let data: any[] = [];

        if (file.name.endsWith(".json")) {
          data = JSON.parse(bstr as string);
        } else {
          const wb = XLSX.read(bstr, { type: "binary" });
          const wsname = wb.SheetNames[0];
          const ws = wb.Sheets[wsname];
          data = XLSX.utils.sheet_to_json(ws);
        }

        if (!Array.isArray(data)) {
          throw new Error("Formato de arquivo inválido. Deve ser um array de objetos.");
        }

        addLog(`Arquivo lido. Processando ${data.length} registros...`, 'info');

        // Process data and geocode if necessary
        const processedData = [];
        for (let i = 0; i < data.length; i++) {
          const item = data[i];
          const provider = {
            name: item.name || item.Nome || item.NOME || "Sem nome",
            type: item.type || item.Tipo || item.TIPO || "F",
            document: item.document || item["CPF/CNPJ"] || "",
            contact: item.contact || item.Contato || item.CONTATO || "",
            service: item.service || item.Descrição || item.DESCRIÇÃO || item.Observação || item.Serviço || "",
            address: item.address || item.Endereço || item.ENDERECO || "",
            radius: parseFloat(item.radius || item.Raio || 10),
            status: item.status || item.Status || "Ativo",
            rating: parseFloat(item.rating || item.Nota || item.Avaliação || 0),
            latitude: parseFloat(item.latitude || item.Latitude || 0),
            longitude: parseFloat(item.longitude || item.Longitude || 0),
          };

          // If coordinates are missing, try to geocode (limit to avoid rate limits)
          if (provider.latitude === 0 && provider.address) {
            try {
              addLog(`[${i+1}/${data.length}] Geocodificando: ${provider.name}`, 'info');
              const geoRes = await fetch(
                `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(provider.address)}&limit=1`,
                {
                  headers: {
                    'Accept-Language': 'pt-BR'
                  }
                }
              );
              
              if (!geoRes.ok) throw new Error(`Status ${geoRes.status}`);
              
              const geoData = await geoRes.json();
              if (geoData && geoData.length > 0) {
                provider.latitude = parseFloat(geoData[0].lat);
                provider.longitude = parseFloat(geoData[0].lon);
                addLog(`[${i+1}/${data.length}] OK: ${provider.name}`, 'success');
              } else {
                addLog(`[${i+1}/${data.length}] Não encontrado: ${provider.address}`, 'warning');
              }
              
              // Aumentado para 1.5s para respeitar limites do Nominatim e evitar bloqueios
              await new Promise(r => setTimeout(r, 1500));
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Falha de rede';
              addLog(`[${i+1}/${data.length}] Erro em "${provider.name}": ${msg}`, 'error');
              // Espera um pouco mais em caso de erro para "limpar" o limite
              await new Promise(r => setTimeout(r, 2000));
            }
          } else {
            addLog(`[${i+1}/${data.length}] Já possui coordenadas: ${provider.name}`, 'info');
          }
          processedData.push(provider);
        }

        let currentMaxId = allProviders.length > 0 ? Math.max(...allProviders.map(p => p.id)) : 0;
        const providersWithIds = processedData.map(p => ({
          ...p,
          id: ++currentMaxId
        })) as Provider[];

        const updatedAllProviders = [...allProviders, ...providersWithIds];
        setAllProviders(updatedAllProviders);
        localStorage.setItem("geoservice_providers", JSON.stringify(updatedAllProviders));

        addLog(`Importação concluída: ${processedData.length} prestadores adicionados.`, 'success');
        alert(`${processedData.length} prestadores importados com sucesso!`);
      } catch (err: any) {
        console.error(err);
        setError(`Erro na importação: ${err.message}`);
      } finally {
        setIsImporting(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    };

    if (file.name.endsWith(".json")) {
      reader.readAsText(file);
    } else {
      reader.readAsBinaryString(file);
    }
  };

  const downloadTemplate = () => {
    const template = [
      {
        NOME: "Exemplo Prestador",
        TIPO: "F",
        "CPF/CNPJ": "000.000.000-00",
        CONTATO: "Nome - (00) 00000-0000",
        DESCRIÇÃO: "Serviço de Exemplo",
        ENDERECO: "Rua Exemplo, 123, Cidade, Estado",
        Raio: 10,
        Status: "Ativo",
        Nota: 5.0,
        Latitude: 0,
        Longitude: 0
      }
    ];

    const ws = XLSX.utils.json_to_sheet(template);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Modelo");
    XLSX.writeFile(wb, "modelo_geoservice.xlsx");
    addLog("Modelo de planilha baixado.", "info");
  };

  const deleteProvider = (id: number) => {
    setConfirmDeleteId(id);
  };

  const confirmDelete = () => {
    if (confirmDeleteId === null) return;
    
    const providerToDelete = allProviders.find(p => p.id === confirmDeleteId);
    if (!providerToDelete) {
      setConfirmDeleteId(null);
      return;
    }

    const updated = allProviders.filter(p => p.id !== confirmDeleteId);
    setAllProviders(updated);
    localStorage.setItem("geoservice_providers", JSON.stringify(updated));
    addLog(`Colaborador "${providerToDelete.name}" removido.`, 'warning');
    setConfirmDeleteId(null);
  };

  const exportToCsv = () => {
    if (allProviders.length === 0) {
      addLog("Nenhum registro para exportar.", "warning");
      return;
    }

    // Preparar dados para o Excel/CSV
    const dataToExport = allProviders.map(p => ({
      ID: p.id,
      Nome: p.name,
      Tipo: p.type,
      Documento: p.document,
      Contato: p.contact,
      Serviço: p.service,
      Endereço: p.address,
      Latitude: p.latitude,
      Longitude: p.longitude,
      Raio: p.radius,
      Status: p.status,
      Nota: p.rating || 0
    }));

    // Usar a biblioteca XLSX para gerar o CSV (garante formatação correta)
    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const csv = XLSX.utils.sheet_to_csv(ws);
    
    // Adicionar BOM para o Excel reconhecer caracteres especiais (UTF-8)
    const blob = new Blob(["\uFEFF" + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `colaboradores_serra_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    addLog("Registros exportados para CSV com sucesso.", "success");
  };

  const retryGeocoding = async (provider: Provider) => {
    addLog(`Tentando localizar novamente: ${provider.name}`, 'info');
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(provider.address)}&limit=1`,
        { headers: { 'Accept-Language': 'pt-BR' } }
      );
      const data = await response.json();

      if (data && data.length > 0) {
        const lat = parseFloat(data[0].lat);
        const lng = parseFloat(data[0].lon);
        
        const updated = allProviders.map(p => 
          p.id === provider.id ? { ...p, latitude: lat, longitude: lng } : p
        );
        
        setAllProviders(updated);
        localStorage.setItem("geoservice_providers", JSON.stringify(updated));
        addLog(`Localização atualizada para ${provider.name}!`, 'success');
      } else {
        addLog(`Endereço ainda não encontrado para: ${provider.name}`, 'warning');
        alert("Não foi possível encontrar este endereço. Tente editar e ser mais específico.");
      }
    } catch (err) {
      addLog(`Erro ao conectar ao serviço de mapas.`, 'error');
    }
  };

  const retryAllFailedGeocoding = async () => {
    // Check for both 0 and NaN or invalid coordinates
    const failedOnes = allProviders.filter(p => !p.latitude || isNaN(p.latitude) || p.latitude === 0);
    
    if (failedOnes.length === 0) {
      addLog("Nenhum registro pendente de localização encontrado.", "info");
      return;
    }

    setIsRetryingAll(true);
    setRetryProgress({ current: 0, total: failedOnes.length });
    addLog(`Iniciando localização em massa de ${failedOnes.length} registros...`, 'info');

    let currentAll = [...allProviders];
    let successCount = 0;

    for (let i = 0; i < failedOnes.length; i++) {
      setRetryProgress({ current: i + 1, total: failedOnes.length });
      const provider = failedOnes[i];
      addLog(`[${i + 1}/${failedOnes.length}] Tentando: ${provider.name}`, 'info');

      try {
        const response = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(provider.address)}&limit=1`,
          { headers: { 'Accept-Language': 'pt-BR' } }
        );
        
        if (!response.ok) throw new Error(`Erro ${response.status}`);
        
        const data = await response.json();

        if (data && data.length > 0) {
          const lat = parseFloat(data[0].lat);
          const lng = parseFloat(data[0].lon);
          
          currentAll = currentAll.map(p => 
            p.id === provider.id ? { ...p, latitude: lat, longitude: lng } : p
          );
          
          // Update state immediately so the table reflects progress
          setAllProviders([...currentAll]);
          localStorage.setItem("geoservice_providers", JSON.stringify(currentAll));
          
          successCount++;
          addLog(`[${i + 1}/${failedOnes.length}] OK: ${provider.name}`, 'success');
        } else {
          addLog(`[${i + 1}/${failedOnes.length}] Não encontrado: ${provider.name}`, 'warning');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro de conexão';
        addLog(`[${i + 1}/${failedOnes.length}] Erro em ${provider.name}: ${msg}`, 'error');
      }

      // Respect rate limit
      await new Promise(r => setTimeout(r, 1500));
    }

    setIsRetryingAll(false);
    addLog(`Processo concluído! ${successCount} registros localizados com sucesso.`, 'success');
  };

  const clearDatabase = () => {
    if (window.confirm("ATENÇÃO: Isso apagará TODOS os prestadores cadastrados. Deseja continuar?")) {
      setAllProviders([]);
      setProviders([]);
      localStorage.removeItem("geoservice_providers");
      addLog("Banco de dados limpo pelo usuário.", "warning");
    }
  };

  // Initial load
  useEffect(() => {
    addLog('Iniciando aplicação...', 'info');
    const saved = localStorage.getItem("geoservice_providers");
    if (saved) {
      const parsed = JSON.parse(saved);
      // Garantir que todos os prestadores tenham o campo rating (migração)
      const migrated = parsed.map((p: any) => ({
        ...p,
        rating: p.rating !== undefined ? p.rating : 0
      }));
      setAllProviders(migrated);
      addLog(`${parsed.length} prestadores carregados do armazenamento local.`, 'success');
    } else {
      addLog('Nenhum dado encontrado. Carregando dados iniciais...', 'info');
      // Seed data if empty
      const seedData: Provider[] = [ 
        { id: 1, name: "Alvenor Pereira Barros", type: "F", document: "292.574.252-15", contact: "Alvenor - alvenorbarros54@gmail.com - (91) 99275-4828", service: "Colaborador", address: "Guanabara - Ananindeua - PA", latitude: -1.3939607, longitude: -48.4137104, radius: 300, status: "Ativo", rating: 4.5 },
        { id: 2, name: "Clesio de Freitas Guedes", type: "F", document: "618.272.666-00", contact: "Clesio - clesioguedesvistorias11@outlook.com - (75) 99908-4823 / (75) 3421-5598 / (75) 99806-3846", service: "Colaborador", address: "Dois de Julho - Alagoinhas - BA", latitude: -12.1473016, longitude: -38.4315216, radius: 300, status: "Ativo", rating: 4.8 },
        { id: 3, name: "Rogerio Vasconcelos", type: "J", document: "01.949.433/0001-50", contact: "Vasconcelos - vasconcelos.sensu@hotmail.com - (81) 99609-4441", service: "Colaborador", address: "Candeias - Recife - PE", latitude: -8.213238, longitude: -34.925851, radius: 300, status: "Ativo", rating: 4.2 },
        { id: 4, name: "Chang Pedro", type: "F", document: "498.664.006-20", contact: "Pedro Chang - changpedro2@yahoo.com.br - (32) 99988-0100 / (32) 3217-3415 / (32) 99116-1629 / Marcos - (32) 3441-4549 / (32) 98889-4549 / Giovani - (32) 99984-0287 / José - (32) 98461-7209", service: "Colaborador", address: "Santa Helena - Juiz de Fora - MG", latitude: -21.7575053, longitude: -43.3561412, radius: 300, status: "Ativo", rating: 4.9 },
        { id: 5, name: "Cristian Francener", type: "F", document: "029.861.299-27", contact: "Cristian - cristian.francener@yahoo.com.br - (55) 96*87954 / (41) 99987-4950 / (41) 984730138 / 96*87954", service: "Colaborador", address: "Divinéia - Paranaguá - PR", latitude: 0, longitude: 0, radius: 300, status: "Ativo", rating: 3.5 },
        { id: 6, name: "Dilson Luis Tombini", type: "F", document: "706.972.498-68", contact: "Tombini@onda.com.br; vistorias@hotmail.com - (46) 8805-7572 / (46) 9933-3826 / (46) 3525-2450", service: "Colaborador", address: "Centro - Planalto - PR", latitude: -25.7765741, longitude: -49.3270131, radius: 300, status: "Ativo", rating: 4.0 },
        { id: 7, name: "Paulo Marques dos Santos Pinto", type: "F", document: "759.466.371-34", contact: "Paulo - Paulovistoria@gmail.com - (67) 3425-7919 / (67) 99972-3801", service: "Colaborador", address: "Jardim Água Boa - Dourados - MS", latitude: -22.2409878, longitude: -54.8037998, radius: 300, status: "Ativo", rating: 4.7 },
        { id: 8, name: "Mizael Alves Dos Santos", type: "F", document: "752.766.662-53", contact: "Mizael - mizael-alves@hotmail.com; mizaelalsantos@gmail.com - (69) 98426-2035 / (69) 99957-2635 / (69) 98125-5432 / (69) 99225-7959 / (69) 3461-5744", service: "Colaborador", address: "Centro - Ouro Preto Do Oeste - RO", latitude: -10.7381212, longitude: -62.244352, radius: 300, status: "Ativo", rating: 4.3 },
        { id: 9, name: "Proseg- Avaliações de Sinistros Ltda", type: "J", document: "02.155.634/0001-49", contact: "Valentin - prosegseguros@sercomtel.com.br;valetinseguros@sercomtel.com.br - (43) 9995-1905 / (43) 3336-9803", service: "Colaborador", address: "Vila Filipin - Londrina - PR", latitude: 0, longitude: 0, radius: 300, status: "Ativo", rating: 3.8 },
        { id: 10, name: "Wander Botelho Neto", type: "F", document: "409.917.336-49", contact: "Wander - wanderbotelho@gmail.com - (31) 99702-0059 / (31) 99267-4677", service: "Colaborador", address: "Grajau - Belo Horizonte - MG", latitude: -19.9385275, longitude: -43.9652037, radius: 300, status: "Ativo", rating: 4.6 },
        { id: 11, name: "Daniel Alves e Silva", type: "F", document: "911.767.276-72", contact: "Daniel Alves - dalvesesilva@yahoo.com.br - (31) 3913-5644 / (31) 99634-0770", service: "Colaborador", address: "Jardim Alvorada - Contagem - MG", latitude: -19.8336901, longitude: -44.0421215, radius: 300, status: "Ativo", rating: 4.1 },
        { id: 12, name: "Gilmar Gomes Ferreira", type: "F", document: "229.969.236-34", contact: "Gilmar - gigofer2000@yahoo.com.br - (31) 99162-3457 / (31) 97300-3435", service: "Colaborador", address: "Prado - Belo Horizonte - MG", latitude: -19.9242039, longitude: -43.9623499, radius: 300, status: "Ativo", rating: 4.4 },
        { id: 13, name: "Adriano Rodrigues Ferreira", type: "F", document: "644.146.045-91", contact: "Adriano - arf.vistorias@hotmail.com - (71) 98527-8195 / (73) 98847-8791", service: "Colaborador", address: "Trobogy - Salvador - BA", latitude: -12.9329398, longitude: -38.4008646, radius: 300, status: "Ativo", rating: 4.0 },
        { id: 14, name: "Didier Correia", type: "F", document: "100.070.593-53", contact: "Didier - didiercorreia@gmail.com - (98) 3246-8156", service: "Colaborador", address: "Vila Vicente Fialho - São Luis - MA", latitude: -2.5108577, longitude: -44.2327494, radius: 300, status: "Ativo", rating: 3.9 },
        { id: 15, name: "Airton Carlos Alves da Trindade Júnior", type: "F", document: "011.832.443-80", contact: "Airton - airtontrindadejr@hotmail.com - (98) 98167-0017 / (99) 99177-3766", service: "Colaborador", address: "Centro - Bacabal - MA", latitude: -3.9687561, longitude: -44.6943732, radius: 300, status: "Ativo", rating: 4.2 },
        { id: 16, name: "Paulo Roberto Araujo de Farias", type: "F", document: "565.094.807-00", contact: "Paulo Roberto - probertofarias@yahoo.com.br; p.ofarias@hotmail.com - (81) 99928-6567 / (81) 99162-1544 / (81) 3094-1544 / (81) 98754-7366 / Silvio  - (81) 99528-7019", service: "Colaborador", address: "Piedade - Jaboatão dos Guararapes - PE", latitude: -8.1756855, longitude: -34.9187594, radius: 300, status: "Ativo" },
        { id: 17, name: "Edson Luiz Sitko", type: "F", document: "729.027.879-87", contact: "Edson L. Sitko - inspetordesinistros@terra.com.br - (44) 3246-5588 / (44) 99900-0063 / (44) 99129-0001", service: "Colaborador", address: "Vila Santo Antonio - Maringá - PR", latitude: -23.4076338, longitude: -51.927132, radius: 300, status: "Ativo" },
        { id: 18, name: "Paula Conceição Comissária de Avarias & Assessoria Ltda", type: "J", document: "13.816.502/0001-37", contact: "Gustavo - vistorias@avarias.com.br; paulaconceicao@avarias.com.br; jailtonb@avarias.com.br; b.jailton@terra.com.br - (13) 97850-4601 / (55) 44*11953 / (13) 97850-4602 / (13) 3219-1233 / (13) 97850-4601 / (13) 98211-1991 / (13) 3219-2269", service: "Colaborador", address: "Centro - Santos  - SP", latitude: -23.9345025, longitude: -46.327468, radius: 300, status: "Ativo" },
        { id: 19, name: "Raimundo de Deus P. dos Santos", type: "F", document: "338.417.567-00", contact: "Raimundo - fotosvistorias@gmail.com - (21) 96673-4852 / (11) 99873-9198 / (21) 3594-2420", service: "Colaborador", address: "Monjolo - São Gonçalo - RJ", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 20, name: "Francisco Carlos de Almeida Paiva", type: "F", document: "335.374.537-87", contact: "Francisco  - fracalp@gmail.com - (11) 5546-8878 / (11) 98757-4543", service: "Colaborador", address: "Largo do Socorro - São Paulo - SP", latitude: -23.6655709, longitude: -46.7120557, radius: 300, status: "Ativo" },
        { id: 21, name: "Jonas Salomão Dutra", type: "F", document: "459.921.429-91", contact: "Jonas Salomão - jonas@comissariodeavarias.com.br  - (47) 99985-5428 / (47) 99918-2811 / (47) 3045-6281 / Nilza Kruscinski - (47) 3045-6281 / (47) 99918-2811", service: "Colaborador", address: "Centro - Itajaí - SC", latitude: -26.9072238, longitude: -48.6605544, radius: 300, status: "Ativo" },
        { id: 22, name: "Nelson Panek Tillmann", type: "F", document: "741.906.369-91", contact: "Nelson - nelsonpanek@uol.com.br; nelsonregusa@gmail.com.br - (49) 3227-0192 / (49) 8806-0464", service: "Colaborador", address: "Penha - Lages - SC", latitude: -27.8106427, longitude: -50.2847761, radius: 300, status: "Ativo" },
        { id: 23, name: "Josean Raimundo Higino Fernandes", type: "F", document: "031.134.606-54", contact: "Josean - joseanf325@gmail.com - (38) 99323-3301", service: "Colaborador", address: "Morada da Serra - Montes Claros - MG", latitude: -16.7604243, longitude: -43.8894024, radius: 300, status: "Ativo" },
        { id: 24, name: "José Sávio Oliveira Câmara", type: "F", document: "223.820.543-87", contact: "José Savio - saviocamara@ig.com.br; savio24horas@uol.com.br; saviovistoria@oi.com.br - (85) 3279-6033 / (85) 98955-1876 / (85) 99978-1876 / 97*67020 / (85) 99209-5115", service: "Colaborador", address: "Cidade dos Funcionários - Fortaleza - CE", latitude: -3.7947477, longitude: -38.4981434, radius: 300, status: "Ativo" },
        { id: 25, name: "João Pereira Passos", type: "F", document: "669.742.675-68", contact: "João Pereira - joaopassosjp50@gmail.com - (71) 99943-8069 / (71) 98828-7782", service: "Colaborador", address: "Caji - Lauro de Freitas - BA", latitude: -12.8643023, longitude: -38.3201692, radius: 300, status: "Ativo" },
        { id: 26, name: "Ivan Costa de Souza Junior", type: "F", document: "615.617.895-34", contact: "Ivan - icsjunior@hotmail.com - (71) 99959-1998 / (71) 98648-6460", service: "Colaborador", address: "Cabula VI - Salvador - BA", latitude: -12.9554366, longitude: -38.438287, radius: 300, status: "Ativo" },
        { id: 27, name: "Prime Serviços Técnicos", type: "J", document: "08.458.554/0001-49", contact: "Danilo Feodrippe de Albuquerque - danilo@primeinspecoes.com.br - (11) 6384-0352 / (81) 8713-5800 / Jean - (81) 8713-3785", service: "Colaborador", address: "Encruzilhada - Recife - PE", latitude: -8.0367282, longitude: -34.8908676, radius: 300, status: "Ativo" },
        { id: 28, name: "Antonio Barbosa de Souza", type: "F", document: "060.528.168-80", contact: "Antonio - toninho.capela@hotmail.com - (44) 99921-7477 / (44) 3029-3956 / (44) 98824-3292 / (44) 99909-9786", service: "Colaborador", address: "Vila Bosque - Maringá - PR", latitude: -23.4339968, longitude: -51.9270069, radius: 300, status: "Ativo" },
        { id: 29, name: "Marcos Roberto Aparecido Costa", type: "F", document: "127.322.538-47", contact: "Marquinho - marcosigarai@gmail.com - (19) 99750-4763 / (19) 99750-5763", service: "Colaborador", address: "Jardim Salete - Taboão da Serra - SP", latitude: -23.6243209, longitude: -46.7970505, radius: 300, status: "Ativo" },
        { id: 30, name: "Marcos Antonio Vilhegas - Acre Reg. Sinistros", type: "F", document: "085.250.518-37", contact: "Marcos Antonio Vilhegas - ma.vilhegas@uol.com.br; marcosantoniovilhegas@gmail.com - (69) 3322-7548 / (69) 99609-3000 / (68) 98112-6000 / (68) 99292-6268 / (68) 98105-2824 / (68) 99915-3895", service: "Colaborador", address: "Centro - Vilhena  - RO", latitude: -12.7425993, longitude: -60.1407373, radius: 300, status: "Ativo" },
        { id: 31, name: "Inspect Manaus Consult. Peritagem - Raimundo N. Santos", type: "J", document: "04.405.288/0001-35", contact: "Raimundo  - inspectmanaus@osite.com.br - (92) 99993-1107 / (92) 98204-1700 / (92) 3226-3375 / (92) 99117-8969 / (92) 3642-2096 / (92) 98138-0704", service: "Colaborador", address: "Flores - Manaus - AM", latitude: -3.0568441, longitude: -60.0033342, radius: 300, status: "Ativo" },
        { id: 32, name: "Miguel Ferreira", type: "F", document: "031.251.222-87", contact: "Miguel - miguel-ferreira@bol.com.br;miranms@gmail.com - (92) 99368-1438 / (92) 3654-3384 / (92) 99128-3458 / (92) 99625-5394", service: "Colaborador", address: "Flores - Manaus - AM", latitude: -3.0568441, longitude: -60.0033342, radius: 300, status: "Ativo" },
        { id: 33, name: "Fidentia Comissaria de Avarias Ltda - Francisco G. dos Santos", type: "J", document: "28.015.642/0001-83", contact: "Francisco - fidentia@vivax.com.br - (92) 3622-4236 / (92) 3622-6682", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 34, name: "Julio Mauro Conceição Bendelak", type: "F", document: "222.922.332-15", contact: "Julio - bendelakcia@gmail.com - (91) 98400-0084 / (91) 3226-3375 / (91) 99117-8969 / (91) 98204-0700 / (91) 9993-2207", service: "Colaborador", address: "Marco - Belém - PA", latitude: -1.4362857, longitude: -48.4589779, radius: 300, status: "Ativo" },
        { id: 35, name: "Jose Silveira Ramos", type: "F", document: "582.261.415-91", contact: "Jose - jsramosr@bol.com.br; joseramosrr@hotmail.com - (77) 3611-0461 / (77) 99996-0060", service: "Colaborador", address: "Vila Rica - Barreiras - BA", latitude: -12.1263202, longitude: -45.0129517, radius: 300, status: "Ativo" },
        { id: 36, name: "Raimundo Salvador de Azevedo e Silva", type: "F", document: "104.393.315-87", contact: "Raimundo  - rservicosseguros@yahoo.com - (77) 99989-9695 / (77) 3423-3981", service: "Colaborador", address: "Urbis - Vitória da Conquista - BA", latitude: -14.9054383, longitude: -40.8382603, radius: 300, status: "Ativo" },
        { id: 37, name: "Djalma Soares Dias", type: "F", document: "897.263.088-87", contact: "Djalma Soares - djalmavistorias@gmail.com - (77) 99965-8321 / (77) 3425-3373 / (75) 99979-3475", service: "Colaborador", address: "Conquista - Vitória da Conquista - BA", latitude: -14.8645082, longitude: -40.8627886, radius: 300, status: "Ativo" },
        { id: 38, name: "Joilson Almeida Vilas Boas", type: "F", document: "209.529.615-04", contact: "Joilson - joilson.atendimentos@hotmail.com; joilson.almeida.boa@bol.com.br - (77) 99920-0211 / (77) 99199-9380 / (77) 3424-6189 / (77) 98845-2232 / (77) 98805 0211", service: "Colaborador", address: "Urbis - Vitória da Conquista - BA", latitude: -14.9054383, longitude: -40.8382603, radius: 300, status: "Ativo" },
        { id: 39, name: "Alan Rodrigues Santos", type: "F", document: "338.399.485-68", contact: "Alan - arodrigues4.0@hotmail.com - (71) 99166-5797 / (71) 98219-9125 / (71) 98646-8898 / (71) 99945-1894 / (71) 3257-5592 / (71) 99102-0874", service: "Colaborador", address: "Barreiras - Salvador - BA", latitude: -12.9440749, longitude: -38.4583423, radius: 300, status: "Ativo" },
        { id: 40, name: "José Elivan Taveira dos Santos", type: "F", document: "766.748.273-04", contact: "José Elivan  - elivan.vistoria@bol.com.br - (85) 3467-1275 / (85) 99119-7305", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 41, name: "Emerson Pereira Silva", type: "F", document: "024.250.837-58", contact: "Juliana - juliane@vistoriadores.com.br;comunicacao@vistoriadores.com.br - (27) 99610-5581 / (27) 98148-2565", service: "Colaborador", address: "Residencial Coqueiral - Vila Velha - ES", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 42, name: "Sidney Eloir Geovanelli", type: "F", document: "674.461.167-49", contact: "Sidney - sidneyvistoria@gmail.com - (27) 3225-2653 / (27) 99815-3423", service: "Colaborador", address: "Goiabeiras - Vitória - ES", latitude: -20.2661875, longitude: -40.3019102, radius: 300, status: "Ativo" },
        { id: 43, name: "Micchell Frank Machado de Souza", type: "F", document: "896.218.241-68", contact: "Micchell - micchell@frankcomissaria.com - (62) 98119-6908 / (62) 3945-6908 / (62) 98201-2223 / (62) 98306-0044 / (62) 99690-3221 / Dayvison Paes Landim Oliveira - dayvison.comissaria@gmail.com - (62) 98245-2625 / Wanderson Hilário de Sousa - wanderson.comissaria@gmail.com - (62) 98201-2223 / Welvis - welvis@frankcomissaria.com - (62) 98201-1942 / Roberto - roberto.comissaria@gmail.com - (62) 98283-0702 / Fernanda - fernanda@frankcomissaria.com - (62) 98306-0011 / Moacir Pereira de Medeiros / Neto - (62) 98172-0386 / Tiago - (62) 98201-0946 / Cesostes Caixeta Amorim (02972369114) / Ademir Menezes - (92) 99494-4436", service: "Colaborador", address: "Setor Nova Suiça - Goiânia - GO", latitude: -16.712736, longitude: -49.2612495, radius: 300, status: "Ativo" },
        { id: 44, name: "Silas Gonçalves Filho", type: "F", document: "597.999.431-91", contact: "Silas - (62) 98122-1662 / (62) 98428-6135", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 45, name: "Silvio Gonçalves Dutra", type: "F", document: "834.635.007-44", contact: "Silvio - silvio@orsaseguros.com.br - (62) 3282-4083 / (62) 98422-2722 / (62) 97400-2065 / (55) 104*210992 / (62) 3286-5452 / Luiz Fernando - (62) 984222722", service: "Colaborador", address: "Jardim da Luz - Goiânia - GO", latitude: -16.7242372, longitude: -49.2350362, radius: 300, status: "Ativo" },
        { id: 46, name: "Eficiência Serviços Técnicos Ltda - Edmilson", type: "J", document: "09.270.793/0001-33", contact: "Edmilson  - eficiencia@veloxmail.com.br - (31) 3450-0671 / (31) 8658-0981", service: "Colaborador", address: "Santa Mônica - Belo Horizonte - MG", latitude: -19.823783, longitude: -43.9745296, radius: 300, status: "Ativo" },
        { id: 47, name: "Luiz Antonio Mascarenhas - JAMA", type: "F", document: "026.028.162-32", contact: "Luiz  - mascarenhas.seguros@bol.com.br - (32) 3754-1266 / (32) 99936-1266", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 48, name: "Ronaldo Dias do Vale", type: "F", document: "751.145.346-53", contact: "Ronaldo  - ronaldovalle@msn.com - (32) 3721-9528 / (32) 8803-4017", service: "Colaborador", address: "Centro - Muriaé - MG", latitude: -21.132418, longitude: -42.358276, radius: 300, status: "Ativo" },
        { id: 49, name: "Gaspar dos Reis Rocha", type: "F", document: "145.745.276-68", contact: "", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 50, name: "SOS Cargas do Triangulo Ltda", type: "J", document: "08.946.199/0001-57", contact: "Denny - CPF IGOR: 076.910.006-69 - cargassinistradas@gmail.com - (34) 99119-6107 / (34) 99660-3773", service: "Colaborador", address: "Lagoinha - Uberlândia - MG", latitude: -18.9299492, longitude: -48.258115, radius: 300, status: "Ativo" },
        { id: 51, name: "Samuel Cançado Flávio", type: "F", document: "042.337.616-01", contact: "Samuel - regulador1@gmail.com - (31) 97400-8000 / (31) 99331-7777", service: "Colaborador", address: "Centro - Belo Horizonte - MG", latitude: -19.9193308, longitude: -43.9403488, radius: 300, status: "Ativo" },
        { id: 52, name: "Hamilton Gaspar do Nascimento", type: "F", document: "533.842.026-00", contact: "Hamilton - hn-servicos@hotmail.com; hngaspar@uai.com.br; hngaspar@ig.com.br; hnhnservicos@gmail.com - (31) 98897-1393", service: "Colaborador", address: "Serrano - Belo Horizonte - MG", latitude: -19.8804315, longitude: -44.0127543, radius: 300, status: "Ativo" },
        { id: 53, name: "JR Vistorias e Regulações - Jorge Reinaldo Campos", type: "J", document: "03.498.416/0001-70", contact: "Jorge  - joseanrhf@ig.com.br - (67) 3752-6024 / (67) 99995-1052", service: "Colaborador", address: "Vila Marcos Roberto - Campo Grande - MS", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 54, name: "Domício Rodrigues Ramos-ME", type: "J", document: "11.036.383/0001-74", contact: "Domicio - domiciorodrigues@uol.com.br; domiciorodrigues@terra.com.br - (67) 98119-2850 / (67) 99684-0190 / (67) 99251-7837 / (67) 3346-4902 / (67) 99275-7307 / Ricardo Kaihara 584.398.549-00 / Fábio Costa 637.462.201-49 / Bruno Bastazini Kaihara 038.737.291-13", service: "Colaborador", address: "Jardim Parati - Campo Grande - MS", latitude: -20.5096684, longitude: -54.6322305, radius: 300, status: "Ativo" },
        { id: 55, name: "João Sergio de Oliveira", type: "F", document: "040.042.562-91", contact: "João Sergio - jsergiovistoriador@hotmail.com - (91) 98272-2767 / (91) 99918-1698 / (91) 3273-0006", service: "Colaborador", address: "Coqueiro - Ananindeua - PA", latitude: -1.369812, longitude: -48.4164749, radius: 300, status: "Ativo" },
        { id: 56, name: "Adari Nicoletti", type: "F", document: "873.430.969-15", contact: "Adari - adarinicoletti22@gmail.com - (91) 98303-0834 / (91) 98806-0404", service: "Colaborador", address: "Tapanã (Icoaraci) - Belém - PA", latitude: -1.322344, longitude: -48.4848892, radius: 300, status: "Ativo" },
        { id: 57, name: "Jorge dos Anjos de Lima Filho", type: "F", document: "059.179.214-15", contact: "Jorge - jorgeanjosfilhovistoriador@hotmail.com - (83) 99112-1623", service: "Colaborador", address: "Santa Rosa  - Campina Grande  - PB", latitude: -7.2337088, longitude: -35.9065523, radius: 300, status: "Ativo" },
        { id: 58, name: "Elo Consultoria - Sandro Ferreira da Silva", type: "J", document: "05.417.393/0001-57", contact: "Sandro Ferreira - sferreira@eloconsultoria.com.br - (81) 3341-8809 / (81) 8837-7993", service: "Colaborador", address: "Pina - Recife - PE", latitude: -8.0963033, longitude: -34.8946884, radius: 300, status: "Ativo" },
        { id: 59, name: "Jose Pereira da Silva", type: "F", document: "748.144.004-20", contact: "Jose Pereira - macayver@bol.com.br  - (87) 8832-4343 / (87) 9939-8276 / Hugo Moraes - (88) 9265-3035 / (88) 8106-6680 / (88) 9634-8012", service: "Colaborador", address: "Centro - Salgueiro - PE", latitude: -8.0688197, longitude: -39.1447644, radius: 300, status: "Ativo" },
        { id: 60, name: "Carcius Eduardo Lucio Lima Cavalcanti", type: "F", document: "988.730.324-00", contact: "Carcius - carciusellc@gmail.com - (81) 98809-3030", service: "Colaborador", address: "Imbiribeira - Recife - PE", latitude: -8.111234, longitude: -34.9124464, radius: 300, status: "Ativo" },
        { id: 61, name: "Elu Matos de Moura", type: "F", document: "373.024.003-00", contact: "Elu Matos  - eluveloz@gmail.com - (86) 9408-5290 / (86) 8835-4341 / (86) 9400-5551 / (86) 9972-3443 / (86) 8105-5873 / Alexandro  - (86) 3086-0270 / (86) 9449-0941", service: "Colaborador", address: "Renascença - Teresina - PI", latitude: -5.0994875, longitude: -42.7410008, radius: 300, status: "Ativo" },
        { id: 62, name: "Antenor Marcos Mateus", type: "F", document: "881.376.519-34", contact: "Antenor - atendimentoserra@outlook.com.br - (45) 99112-4120 / (45) 3228-1010 / (45) 99128-4120 / (45) 99113-4120 / marciana mateus - cpf: 787.622.869-00 / Não Atender os Corretores Ligacorr, Dinâmica e Vip", service: "Colaborador", address: "14 de Novembro - Cascavel - PR", latitude: -24.9872022, longitude: -53.480925, radius: 300, status: "Ativo" },
        { id: 63, name: "Edson Alex Lima Nogueira", type: "F", document: "027.707.649-85", contact: "Edson Alex Lima - alexlimaseguros@yahoo.com.br; alex@fenixcuritiba.com.br; angelfernandabetezek@ymail.com; emerson.seguros@yahoo.com.br - (41) 99702-6484 / (11) 99978-9683 / (41) 99825-7143 / (41) 98850-5760 / (04) 97814-6685 / 55*85*252338 / (41) 9711-6536  / (41) 99216-5938 / (41) 3019-0415 / Cesar Aparecido Ferreira de Jesus - cesarf@grupovital.com.br - (41) 99869-4319 / Antonio C. Santos - toninho.sinistros@hotmail.com; toninho@fenixcuritiba.com.br - (41) 99922-6837 / Emerson Halles - emerson.seguros@yahoo.com.br - (41) 98850-5760 / (43) 141719 / Fenix Curitiba (Escritorio) - escritorio@fenixcuritiba.com.br - (41) 3045-7338 / Jose Carlos - josecarlosregulador@hotmail.com - (41) 99196-4687 / (41) 99782-5732 / Paulo B. Lima - blpaulo@hotmail.com; paulo@fenixcuritiba.com.br - (41) 99229-5689 / (41) 99825-7143 / Luiz Alexandre - luiznunesperito@hotmail.com - (41) 99991-1604 / (41) 99844-4541 / Júlio André Vaz - julioandrevaz@hotmail.com - (41) 99940-0121 / Wiliam F. Bernarde - (41) 99940-0121 / Dra. Angel Fernanda Betezek Nogueira - angelfernandabetezek@ymail.com - (41) 99711-6536", service: "Colaborador", address: "Rebouças - Curitiba - PR", latitude: -25.4444772, longitude: -49.2646681, radius: 300, status: "Ativo" },
        { id: 64, name: "Sergio Bamondes Appel", type: "F", document: "781.915.218-49", contact: "Sergio  - sergioappel@uol.com.br - (41) 3427-1640 / (41) 98415-5460", service: "Colaborador", address: "Conjunto Residencial Prefeito Cominese - Paranaguá - PR", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 65, name: "Bergson Sudan", type: "F", document: "667.761.989-34", contact: "Bergson - bergson.seguros@yahoo.com - (41) 3779-2780 / (41) 99137-6290 / 15*1490", service: "Colaborador", address: "Uberaba - Curitiba - PR", latitude: -25.4849252, longitude: -49.2153133, radius: 300, status: "Ativo" },
        { id: 66, name: "Cesar Aparecido de Ferreira de Jesus", type: "F", document: "541.210.359-68", contact: "Cesar - cesarfjesus@gmail.com - (41) 99869-4319", service: "Colaborador", address: "Centro - Curitiba - PR", latitude: -25.4312608, longitude: -49.2712771, radius: 300, status: "Ativo" },
        { id: 67, name: "Luiz Raimundo Alves Crestani", type: "F", document: "200.484.089-72", contact: "Luiz Raimundo  - alexlimaseguros@yahoo.com - (41) 98807-1486 / (41) 98855-8480", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 68, name: "Adriano Jose dos Santos", type: "F", document: "026.899.989-98", contact: "Adriano  - adrianojsan@hotmail.com - (41) 3032-4270 / (41) 99654-0363 / (41) 3393-1038 / 90*71445", service: "Colaborador", address: "Agua Verde - Curitiba - PR", latitude: -25.4552633, longitude: -49.2828084, radius: 300, status: "Ativo" },
        { id: 69, name: "Silvio Conceição Barbosa da Costa", type: "F", document: "661.489.877-91", contact: "Silvio  - silviocbcosta@gmail.com - (21) 3977-0285 / (21) 7834-1336 / (55) 24*7718", service: "Colaborador", address: "Olaria - Rio de Janeiro - RJ", latitude: -22.8484866, longitude: -43.2706124, radius: 300, status: "Ativo" },
        { id: 70, name: "Séculos Gerenc. Riscos e Transp. de Cargos", type: "J", document: "03.853.044/0001-52", contact: "Luiz Gustavo - gustavoseculos@gmail.com - (21) 3437-7259 / 32*10866 / (21) 97838-4273 / 32*10867 / (21) 97838-4236 / Vistoriador - vistoriador.seculos24h@gmail.com / Seculos 24h - seculos24h@gmail.com", service: "Colaborador", address: "Jd. Carioca  - Rio de Janeiro  - RJ", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 71, name: "Alexandre Costa de Andrade", type: "F", document: "984.651.637-15", contact: "Alexandre - surveyml@terra.com.br - (21) 3887-4551 / (21) 99105-2125 / (21) 97893-2956 / 32*4028 / 32*7730", service: "Colaborador", address: "Bom Sucesso - Rio de Janeiro - RJ", latitude: -22.2715265, longitude: -42.795384, radius: 300, status: "Ativo" },
        { id: 72, name: "Pedro de Souza Campos", type: "F", document: "594.023.507-72", contact: "Pedro Souza - pedro.sinistro@oi.com.br - (21) 2471-3331 / (21) 98811-0195", service: "Colaborador", address: "Colégio - Rio de Janeiro - RJ", latitude: -22.83979, longitude: -43.3357623, radius: 300, status: "Ativo" },
        { id: 73, name: "RG Sinistros & Pericias", type: "J", document: "02.107.690/0001-08", contact: "Reinaldo Santos - reinaldosantos2@uol.com.br - (69) 99222-6279 / (69) 99271-3166 / (69) 9269-2021", service: "Colaborador", address: "Nova Floresta  - Porto Velho  - RO", latitude: -8.7879938, longitude: -63.8879174, radius: 300, status: "Ativo" },
        { id: 74, name: "Claudio Rafael Goeliner", type: "F", document: "189.201.870-53", contact: "Claudio  - camabi@bol.com.br - (54) 3313-2799 / (54) 9976-2285", service: "Colaborador", address: "Vila Petrópolis - Passo Fundo - RS", latitude: -28.2520298, longitude: -52.3861358, radius: 300, status: "Ativo" },
        { id: 75, name: "Carlos Sanches", type: "F", document: "221.292.350-34", contact: "Carlos  - multiriscos@via-rs.net - (51) 99281-7794 / (51) 3483-6651 / (51) 99353-6691 / (51) 3483-6543", service: "Colaborador", address: "Aparecida - Alvorada - RS", latitude: -30.0244792, longitude: -51.0563062, radius: 300, status: "Ativo" },
        { id: 76, name: "Cláudio Lúcio Monteiro Furquim", type: "F", document: "584.966.700-82", contact: "Claudio - clfmonteiro@hotmail.com - (55) 8429-8727 / (55) 9183-1617 / (55) 3430-1779 / (55) 9966-7773", service: "Colaborador", address: "Centro - São Borja - RS", latitude: -28.6601185, longitude: -56.0058023, radius: 300, status: "Ativo" },
        { id: 77, name: "Paulo Sergio Guterres Goulart", type: "F", document: "569.322.940-87", contact: "Paulo - paulo@rgassessoria.com; paulogoulart.2011@hotmail.com - (55) 99660-8910 / (55) 98404-0908 / (55) 3411-1070", service: "Colaborador", address: "São Miguel  - Uruguaina  - RS", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 78, name: "Flávio Tadeu Valério Costa", type: "F", document: "205.991.880-49", contact: "Flavio - flaviotvc@ibest.com.br - (53) 3242-7074 / (53) 99105-5850 / (53) 98427-5078 / (53) 99972-5999", service: "Colaborador", address: "Estrela D'Alva - Bagé - RS", latitude: -31.3357362, longitude: -54.0956485, radius: 300, status: "Ativo" },
        { id: 79, name: "Rogério Barbosa da Silva", type: "F", document: "355.282.570-34", contact: "Rogerio - rogeriobarbosa1352@gmail.com - (51) 99858-1404", service: "Colaborador", address: "Morungava - Gravatai - RS", latitude: -29.8346379, longitude: -50.9085122, radius: 300, status: "Ativo" },
        { id: 80, name: "Ederson Flores Dornelles", type: "F", document: "914.943.200-10", contact: "Ederson - ederson.dornelles@hotmail.com - (54) 99627-6060 / (54) 99627-6067", service: "Colaborador", address: "Koller - Erechim - RS", latitude: -27.6432825, longitude: -52.2919243, radius: 300, status: "Ativo" },
        { id: 81, name: "Vinicius Gaspar da Silva", type: "F", document: "752.550.140-87", contact: "Vinicius - volarereguladora@volarereguladora.com.br; vistoria@volarereguladora.com.br - (51) 99767-6717 / (51) 99862-9390 / (51) 99947-5570", service: "Colaborador", address: "Tristeza - Porto Alegre - RS", latitude: -30.1103175, longitude: -51.2566695, radius: 300, status: "Ativo" },
        { id: 82, name: "Julio Basilio Rufo Flores", type: "F", document: "107.416.400-82", contact: "Julio - julioseguros@gmail.com - (47) 9657-0066 / (47) 8870-5106 / (47) 3383-1973", service: "Colaborador", address: "Ponta Aguda - Blumenau - SC", latitude: -26.9158716, longitude: -49.0642816, radius: 300, status: "Ativo" },
        { id: 83, name: "Valter Farias de Lima", type: "F", document: "460.321.509-68", contact: "Valter  - vistoriavalter@hotmail.com - (49) 99965-9883 / (49) 98407-1305 / (49) 98865-1935 / (49) 3322-4985 / (49) 99151-9583", service: "Colaborador", address: "Maria Goretti - Chapecó - SC", latitude: -27.1002925, longitude: -52.6028026, radius: 300, status: "Ativo" },
        { id: 84, name: "Charles Rotta", type: "F", document: "621.231.499-34", contact: "Charles Rota  - charles@comissariodeavarias.com.br - (48) 3206-7008 / (48) 9972-5489 / (48) 3244-7008", service: "Colaborador", address: "Estreito - Florianópolis - SC", latitude: -27.5883596, longitude: -48.59048, radius: 300, status: "Ativo" },
        { id: 85, name: "José Flávio Comandulli", type: "F", document: "526.326.449-68", contact: "Flavio@omegaps.com.br - (47) 3026-3867 / (47) 3026-1406", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 86, name: "Sidnei Boaventura da Silva", type: "F", document: "203.936.012-34", contact: "Sidnei - erd.larges@uol.com.br - (49) 9972-5407", service: "Colaborador", address: "Santa Maria - Lages - SC", latitude: -27.8013243, longitude: -50.2994435, radius: 300, status: "Ativo" },
        { id: 87, name: "Marcos Marchi", type: "F", document: "523.142.279-72", contact: "Marcos - vistoriasmarcos@gmail.com - (47) 99174-4055 / (47) 98825-8460 / (47) 98804-0342 / (47) 3525-0489", service: "Colaborador", address: "Taboão - Rio do Sul - SC", latitude: -27.210391, longitude: -49.616596, radius: 300, status: "Ativo" },
        { id: 88, name: "Dimitrius Dias de Oliveira", type: "F", document: "913.066.710-00", contact: "Dimitrius - dimitrius_vistorias@yahoo.com.br - (47) 3248-8220 / (47) 9987-0446", service: "Colaborador", address: "Itajai - SC", latitude: -26.9046787, longitude: -48.6552979, radius: 300, status: "Ativo" },
        { id: 89, name: "Mauro Edson do Espirito Santo", type: "F", document: "028.658.109-41", contact: "Mauro - mauroeesanto@bol.com.br - (48) 99182-4828 / (41) 99588-0650", service: "Colaborador", address: "Barreiros - São José - SC", latitude: -27.5799, longitude: -48.6075, radius: 300, status: "Ativo" },
        { id: 90, name: "Manoel Nogueira Filho", type: "F", document: "089.563.338-82", contact: "Manoel  - mn-filho@brturbo.com.br - (63) 3415-1558 / (63) 99283-2754 / (63) 98132-4848", service: "Colaborador", address: "Bela Vista - Araguaína - TO", latitude: -7.1599559, longitude: -48.2025147, radius: 300, status: "Ativo" },
        { id: 91, name: "Agilberto Araujo", type: "F", document: "551.467.328-68", contact: "Agilberto  - agilbertosinistro@bol.com.br - (63) 3571-2802 / (63) 98418-6858 / (63) 98148-0018 / (63) 99289-3818", service: "Colaborador", address: "Centro (Taquaralto) - Palmas - TO", latitude: -10.3473798, longitude: -48.2904402, radius: 300, status: "Ativo" },
        { id: 92, name: "João Batista Ribeiro Araujo", type: "F", document: "089.563.338-82", contact: "João  - batista.to@hotmail.com -  / (63) 99268-4446 / (63) 3571-1717", service: "Colaborador", address: "Santa Fé - Palmas - TO", latitude: -9.937939, longitude: -49.513324, radius: 300, status: "Ativo" },
        { id: 93, name: "Ricardo Luiz Ribeiro Araujo", type: "F", document: "963.664.781-04", contact: "Ricardo - ricardo.agilnorte@gmail.com - (63) 99200-7471 / (63) 3312-4769 / (63) 99248-8992 / (63) 99965-0690", service: "Colaborador", address: "Centro  - Gurupi - TO", latitude: -11.7208621, longitude: -49.0953871, radius: 300, status: "Ativo" },
        { id: 94, name: "Jackson Lima da Silva", type: "F", document: "999.799.781-00", contact: "Jackson - (63) 99228-0054", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 95, name: "Edgar Dutra Furtado", type: "F", document: "003.729.419-90", contact: "Edgar - edgar_dutra@hotmail.com - (47) 98405-8934 / (47) 99157-6310 / (47) 3444-2728", service: "Colaborador", address: "Praia Grande - São Francisco do Sul - SC", latitude: -26.2370149, longitude: -48.5058162, radius: 300, status: "Ativo" },
        { id: 96, name: "Paulo Francisco Majeski", type: "F", document: "563.979.099-72", contact: "Paulo  - vistorias.canoinhas@gmail.com - (47) 3622-5398 / (47) 98481-8506 / (42) 98831-5881 / (47) 99641-5522", service: "Colaborador", address: "Canoinhas  - SC", latitude: -26.1755121, longitude: -50.3949592, radius: 300, status: "Ativo" },
        { id: 97, name: "Sinistros Seviços Tecnicos", type: "J", document: "09.291.110/0001-24", contact: "Roberto, Ricardo e André  - (16) 3234-0609 / (16) 98131-1755", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 98, name: "Empresa Sindicância José Carlos Sá", type: "J", document: "02.828.798/0001-90", contact: "Jose  - megaauditoria@megaauditoriaseguros.com.br - (11) 5061-3239 / (11) 98494-3440 / 3*996", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 99, name: "Renato Domingues Vichinski", type: "F", document: "166.557.588-67", contact: "", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 100, name: "Adelmo da Silva Paiva", type: "F", document: "166.949.338-51", contact: "Adelmo - adelmopaiva@gmail.com - (11) 94785-7128 / (11) 4653-2287 / (11) 97397-7263 / (55) 1*47557 / adelmo - adelmopaiva@gmail.com", service: "Colaborador", address: "Planalto  - Aruja  - SP", latitude: -23.402635, longitude: -46.3173709, radius: 300, status: "Ativo" },
        { id: 101, name: "Jose Clovis dos Santos", type: "F", document: "111.326.318-07", contact: "Clovis - jclovis016@gmail.com - (11) 99932-8902 / (11) 96677-1827 / Clovis - arletejcjv@outlook.com", service: "Colaborador", address: "Vila Rio de Janeiro - Guarulhos - SP", latitude: -23.4461203, longitude: -46.5360054, radius: 300, status: "Ativo" },
        { id: 102, name: "Marcio Nottari", type: "F", document: "087.290.478-46", contact: "Marcio Nottari - mnottari@gmail.com - (11) 96358-8120 / (11) 2047-5177 / 35*34*52600", service: "Colaborador", address: "Jardim das Oliveiras - São Paulo - SP", latitude: -20.7721022, longitude: -49.4116468, radius: 300, status: "Ativo" },
        { id: 103, name: "Lucas Nunes do Prado", type: "F", document: "344.389.088-17", contact: "Lucas  - lucaloko04@gmail.com - (11) 2405-2658 / (11) 99260-7459", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 104, name: "Isiquiel Antonio da Silva", type: "F", document: "174.941.251-91", contact: "Iziquiel  - reguladora@gmail.com - (45) 99158-5405 / (45) 3038-5788 / (45) 99145-8845 / Jacson Rubens da Silva  - reguladora@gmail.com - (45) 99946-4000 / Elienay Rosa Martins  - reguladora@gmail.com - (45) 99137-7741", service: "Colaborador", address: "Vila Tolentino - Cascavel - PR", latitude: -24.9733252, longitude: -53.4683812, radius: 300, status: "Ativo" },
        { id: 105, name: "Cleverson Ferreira de Oliveira", type: "F", document: "046.361.959-57", contact: "Cleverson  - cleversonfoliveira@hotmail.com - (41) 3055-1621 / (41) 99236-5443 / (41) 99657-6669 / (41) 98816-5672", service: "Colaborador", address: "Palmital - Colombo - PR", latitude: -25.3733608, longitude: -49.1652882, radius: 300, status: "Ativo" },
        { id: 106, name: "José de Paula Santos Júnior", type: "F", document: "026.910.334-14", contact: "Jose de Paula - josedepaulajr@yahoo.com.br - (84) 98822-5554 / (84) 99193-8446 / (84) 98104-8894 / (84) 99966-1781", service: "Colaborador", address: "Neópolis - Natal - RN", latitude: -5.8666079, longitude: -35.2088062, radius: 300, status: "Ativo" },
        { id: 107, name: "Luiz Ortiz Leandro", type: "F", document: "224.026.238-96", contact: "Luiz Ortiz - luizorleandro@hotmail.com - (11) 98955-3677", service: "Colaborador", address: "Nova Petrópolis - São Bernardo do Campo - SP", latitude: -23.7080705, longitude: -46.5396292, radius: 300, status: "Ativo" },
        { id: 108, name: "Jose Carlos Alves do Santos", type: "F", document: "107.950.608-07", contact: "Abner - atendimento.vcp@bol.com.br - (19) 974236237 / (19) 97165-8288 / 14*1012272 / José Carlos - Ranur - chila.jcarlos@gmail.com; atendimento.vcp@bol.com.br - (19) 97821-2703 / 1*15578", service: "Colaborador", address: "Campinas  - SP", latitude: -22.9056391, longitude: -47.059564, radius: 300, status: "Ativo" },
        { id: 109, name: "Antonio Carlos Leandro Pereira", type: "F", document: "611.003.905-53", contact: "Antonio Carlos Leandro - vistoriaantoniocarlos@gmail.com - (74) 3611-2663 / (74) 98142-3727", service: "Colaborador", address: "Jd. Alencar - Juazeiro  - BA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 110, name: "Mauricio Santos Rabello", type: "F", document: "905.544.007-82", contact: "Maurício - mauricio.atendimento@gmail.com - (21) 99933-3695 / (21) 2743-0472 / (21) 97575-0506", service: "Colaborador", address: "Vila Muqui - Teresópolis - RJ", latitude: -22.4100894, longitude: -42.9746901, radius: 300, status: "Ativo" },
        { id: 111, name: "Rogério da Silva Ramos", type: "F", document: "", contact: "Rogerio da Silva Ramos - rogerioseg.eunapolis@gmail.com - (73) 3281-0222 / (73) 9932-2926", service: "Colaborador", address: "Itapuã - Eunápolis - BA", latitude: -16.3943121, longitude: -39.589454, radius: 300, status: "Ativo" },
        { id: 112, name: "Brunno Araujo Vinagre", type: "F", document: "904.489.365-34", contact: "Brunno - brunno.vinagre@gmail.com - (79) 99933-9975 / (79) 98830-0448", service: "Colaborador", address: "Aruana - Aracaju - SE", latitude: -11.0117971, longitude: -37.0832881, radius: 300, status: "Ativo" },
        { id: 113, name: "Cid Rui Canda Silva", type: "F", document: "258.006.715-91", contact: "CID - cid.canda@gmail.com - (71) 99311-8528 / (71) 98715-3515 / (71) 99333-5830", service: "Colaborador", address: "IAPI - Salvador - BA", latitude: -12.9528018, longitude: -38.4800883, radius: 300, status: "Ativo" },
        { id: 114, name: "Ricardo Rampi", type: "F", document: "566.392.366-72", contact: "Ricardo Ramp - ricardorampi@hotmail.com - (31) 99194-2547 / (31) 3476-6730", service: "Colaborador", address: "Castelo - Belo Horizonte - MG", latitude: -19.8793017, longitude: -43.9995988, radius: 300, status: "Ativo" },
        { id: 115, name: "Portela e Garcez Serv. Téc. Seguros Ltda", type: "J", document: "11.417.754/0001-68", contact: "Portela e Garcez - amplavistorias@amplavistorias.com;leandro@amplavistorias.com;silvio@amplavistorias.com - (51) 3077-0570 / (51) 98177-4767 / (11) 99684-5042 / Leandro Muniz Portela - leandro@amplavistorias.com - (51) 98177-4767 / Silvio Johnson Garcez Junior - silvio@amplavistorias.com - (51) 98114-2282 / (51) 98186-6582 / Carlos Augusto Baumhardt - (51) 99729-3851 / Rafael Bento Silveira Antunez - (51) 99692-0701 / Jerônimo Belíssimo - CPF  995.749.420-15 ", service: "Colaborador", address: "Estância Velha - Canoas - RS", latitude: -29.9169458, longitude: -51.1435146, radius: 300, status: "Ativo" },
        { id: 116, name: "João Rodinei Bussata", type: "F", document: "527.072.459-68", contact: "João Rodinei  - joaorodinei@hotmail.com - (44) 3031-1857 / (44) 99856-8636", service: "Colaborador", address: "Zona 07 - Maringá - PR", latitude: -23.4123942, longitude: -51.9342613, radius: 300, status: "Ativo" },
        { id: 117, name: "Jose Wilson Andrade Simões", type: "F", document: "097.298.605-72", contact: "Jose Wilson - wilson0605@gmail.com - (73) 99116-4712 / (73) 99112-2632", service: "Colaborador", address: "Conceição - Itabuna - BA", latitude: -14.7908787, longitude: -39.2695785, radius: 300, status: "Ativo" },
        { id: 118, name: "ACSO Reguladora de Sinistro Ltda", type: "J", document: "05.384.823/0001-81", contact: "Angelo - angeloolivan1705@gmail.com - (16) 98146-8892 / (16) 98192-0613 / (16) 98192-0682", service: "Colaborador", address: "City Ribeirão - Ribeirão Preto - SP", latitude: -21.2155941, longitude: -47.7810541, radius: 300, status: "Ativo" },
        { id: 119, name: "Dourival Lourival Luckina", type: "F", document: "022.668.679-54", contact: "Dourival  - dluckina@hotmail.com - (48) 99632-0881 / Edson Philyppe Alves Gonçalves  - edsonphilyppe@gmail.com  - (48) 98808-5852", service: "Colaborador", address: "Estreito - Florianópolis - SC", latitude: -27.5883596, longitude: -48.59048, radius: 300, status: "Ativo" },
        { id: 120, name: "Carlos Alberto Peixoto", type: "F", document: "057.812.878-09", contact: "Carlos Alberto  - carlos.com.avarias@gmail.com - (11) 97737-3407 / (55) 11*21356 / (11) 4726-8548 / (11) 99738-8410 / (11) 99738-8410 / 11*21356", service: "Colaborador", address: "Vila Natal - Mogi das Cruzes - SP", latitude: -23.5334419, longitude: -46.1798315, radius: 300, status: "Ativo" },
        { id: 121, name: "Jose Vieira Paradelas", type: "F", document: "063.406.248-47", contact: "ParadelaS - joseparadelas@yahoo.com.br - (32) 98461-7209 / (32) 3722-1632 / (32) 99106-9666 / (32) 3728-3757 / (32) 99802-0466", service: "Colaborador", address: "Cerâmica  - Muriaé - MG", latitude: -21.1316693, longitude: -42.373804, radius: 300, status: "Ativo" },
        { id: 122, name: "Edivaldo Monteiro Pimenta Costa", type: "F", document: "878.961.766-53", contact: "Edivaldo  - vadomonteiro@gmail.com  - (33) 99981-9015 / (33) 3276-2922 /  / (33) 99809-7534", service: "Colaborador", address: "Gran Duquesa  - Governador Valadares - MG", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 123, name: "Roberdario Souza Diniz", type: "F", document: "297.474.656-04", contact: "Roberdario - diniz.reguladora@gmail.com - (33) 3225-1885 / (33) 9951-3661 / (33) 9127-7964", service: "Colaborador", address: "São Pedro - Governador Valadares - MG", latitude: -18.8463584, longitude: -41.9286027, radius: 300, status: "Ativo" },
        { id: 124, name: "Julio Gomes dos Santos", type: "F", document: "237.352.015-04", contact: "(75) 3418-6071", service: "Colaborador", address: "s/n - Riacho da Guia - BA", latitude: -12.010514, longitude: -38.3633717, radius: 300, status: "Ativo" },
        { id: 125, name: "Reboque São Francisco", type: "J", document: "02.365.654/0001-44", contact: "Reboque São Francisco - reboquesaofrancisco@hotmail.com - (86) 3231-9177 / (86) 99989-7031 / Francisco Pereira O. Junior - (86) 99961-3585 / Jose Ribamar do Carmo - (86) 99441-5567 / Robert da Silva Rodrigues - (86) 99457-0155 / Gicelio O. Santos - (86) 99975-4658 / Francinaldo S. Calaço - (86) 99494-1757", service: "Colaborador", address: "Green Park - Teresina - PI", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 126, name: "Vergilino Francisco Petry", type: "F", document: "100.265.687-72", contact: "Petry - petryseg@yahoo.com - (41) 3254-6505 / (41) 9976-1236", service: "Colaborador", address: "Pilarzinho - Curitiba - PR", latitude: -25.3964045, longitude: -49.2875411, radius: 300, status: "Ativo" },
        { id: 127, name: "David Claudino da Silva", type: "F", document: "057.613.224-12", contact: "David - davidclaudino1@hotmail.com - (81) 98151-1880 / (81) 98708-4151 / (81) 99177-5900", service: "Colaborador", address: "Afogados - Recife - PE", latitude: -8.0755654, longitude: -34.9078066, radius: 300, status: "Ativo" },
        { id: 128, name: "Raniere Eduardo da Silva Rodrigues", type: "F", document: "042.308.826-29", contact: "Raniere - contato@vstonline.com.br - (31) 99848-1814 / (31) 99189-9407 / (31) 3646-9407 / (31) 99361-1055", service: "Colaborador", address: "Estrela Dalva - Belo Horizonte - MG", latitude: -19.9731323, longitude: -44.0615062, radius: 300, status: "Ativo" },
        { id: 129, name: "Leonardo Nunes de Sousa", type: "F", document: "409.036.748-40", contact: "(11) 3593-8397 / (11) 98106-0664", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 130, name: "Adriano Galvão do Espirito Santo", type: "F", document: "787.214.074-87", contact: "Adriano  - adrianogalvao_adm@hotmail.com.br - (82) 3223-7104 / (82) 9978-3363", service: "Colaborador", address: "Prado - Maceió - AL", latitude: -9.6694197, longitude: -35.7490135, radius: 300, status: "Ativo" },
        { id: 131, name: "Julio Cesar Fintelman Torres", type: "F", document: "574.474.626-91", contact: "Julio Cesar - juliofintelman@yahoo.com.br - (27) 98186-1080 / (27) 3201-8396 / (27) 98182-7960", service: "Colaborador", address: "Jardim Camburi - Vitória - ES", latitude: -20.2604581, longitude: -40.2722668, radius: 300, status: "Ativo" },
        { id: 132, name: "Hallysson Wagner Pedroza Ferreira", type: "F", document: "025.489.884-06", contact: "Hallysson Wagner Pedroza Ferreira - hallysson.wagner@gmail.com.br - (71) 99221-3633 / (71) 99691-0570 / (71) 99612-6232 / (71) 3374-6188", service: "Colaborador", address: "Vila Laura - Salvador - BA", latitude: -12.9700833, longitude: -38.4879687, radius: 300, status: "Ativo" },
        { id: 133, name: "Deivid Furtado Ramires", type: "F", document: "945.189.390-34", contact: "Deivid - amiresrg@hotmail.com - (53) 98452-9096 / (53) 3231-3293", service: "Colaborador", address: "Centro - Rio Grande - RS", latitude: -29.9766491, longitude: -50.1278714, radius: 300, status: "Ativo" },
        { id: 134, name: "Wanderson Eustaquio Ferreira", type: "F", document: "011.999.066-03", contact: "Wanderson Eustaquio Ferreira - (31) 3331-2067", service: "Colaborador", address: "Itaipu - Belo Horizonte - MG", latitude: -19.9900111, longitude: -44.0498414, radius: 300, status: "Ativo" },
        { id: 135, name: "Luiz Francisco Dias", type: "F", document: "533.871.208-34", contact: "Luiz Francisco Dias - audit.segluiz@gmail.com - (41) 99145-6695 / (41) 99734-5127 / (41) 3266-1291 / (41) 99607-7942", service: "Colaborador", address: "Cajuru - Curitiba - PR", latitude: -25.4533496, longitude: -49.2130027, radius: 300, status: "Ativo" },
        { id: 136, name: "Marcos Aurelio Rocha Vila Bela e Silva", type: "F", document: "231.009.317-34", contact: "Marcos Vila Bela  - m.villabella@hotmail.com - (21) 99975-0923", service: "Colaborador", address: "Inhaúma - Rio de Janeiro - RJ", latitude: -22.8715476, longitude: -43.2823466, radius: 300, status: "Ativo" },
        { id: 137, name: "Alexandre Barbosa", type: "F", document: "004.783.817-51", contact: "Alexandre Barbosa  - peritoalexandre@hotmail.com;sgodirfor02@tjrs.jus.br;evelyn2130@hotmail.com;xandaolocutor@r7.com - (21) 3601-2175 / (21) 7733-7769 / 91*222664", service: "Colaborador", address: "Rio de Janeiro - RJ", latitude: -22.9110137, longitude: -43.2093727, radius: 300, status: "Ativo" },
        { id: 138, name: "Elson Nonato da Silva", type: "F", document: "100.543.835-87", contact: "Elson - vistorias.br@gmail.com; ensil5@hotmail.com - (71) 99984-1703 / (71) 98689-6430 / (71) 3018-1703", service: "Colaborador", address: "Pituba - Salvador - BA", latitude: -12.9992595, longitude: -38.4554978, radius: 300, status: "Ativo" },
        { id: 139, name: "Jean Fábio Magalhães Costa", type: "F", document: "035.902.534-01", contact: "Jean - jeanf.neinspecoes@terra.com.br; jeanfabiomc@uol.com.br; jeanf.neinspecoes@hotmail.com - (81) 99804-3484 / (81) 99702-1591 / (81) 98844-7595", service: "Colaborador", address: "Boa Viagem - Recife - PE", latitude: -8.1235027, longitude: -34.9033955, radius: 300, status: "Ativo" },
        { id: 140, name: "Luiz Teles da Silva Filho", type: "F", document: "321.042.354-72", contact: "Luiz Teles  - luiz_teles@terra.com.br - (81) 99966-8078 / (81) 3465-8455", service: "Colaborador", address: "Boa Viagem - Recife - PE", latitude: -8.1235027, longitude: -34.9033955, radius: 300, status: "Ativo" },
        { id: 141, name: "Elius Marcus Cardoso", type: "F", document: "372.084.706-34", contact: "Elius  - elius.cardoso@yahoo.com.br - (31) 99412-6131 / (31) 3596-5063 / (31) 99737-9441 / (31) 98376-1702 / (31) 99157-8514 / (31) 98619-6918 / (31) 99412-6131 / (31) 995646131", service: "Colaborador", address: "Alvorada - Betim - MG", latitude: -19.9387997, longitude: -44.0976353, radius: 300, status: "Ativo" },
        { id: 142, name: "Nauberto Sebastião Salim Miguez", type: "F", document: "506.202.156-15", contact: "nmvistorias@gmail.com - (33) 3523-3255 / (33) 98819-9357 / (33) 99964-3286", service: "Colaborador", address: "Bela Vista  - Teofilo Otoni  - MG", latitude: -17.8457333, longitude: -41.5111989, radius: 300, status: "Ativo" },
        { id: 143, name: "Anderson Gonçalves do Nascimento", type: "F", document: "165.176.818-84", contact: "Anderson - anderson.goncalves.n@outlook.com;anderson.goncalves.n@gmail.com - (11) 95388-3824 / (19) 3363-2419 / (19) 99841-7374", service: "Colaborador", address: "Vila Firmiano Pinto - Paulinia - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 144, name: "Adonai de Castro e Silva", type: "F", document: "054.153.257-00", contact: "Adonai - adonaics@hotmail.com; acssurveyor@gmail.com - (21) 97286-0950", service: "Colaborador", address: "Vila Kosmos - Rio de Janeiro - RJ", latitude: -22.853597, longitude: -43.3032021, radius: 300, status: "Ativo" },
        { id: 145, name: "Servoprest Apoio Administrativo Ltda", type: "J", document: "17.032.019/0001-12", contact: "João Luiz - servoprest@gmail.com - (21) 96453-0848 / (21) 98207-4160 / (21) 3062-6632 / (55) 106*160639", service: "Colaborador", address: "Itaipuaçu - Maricá - RJ", latitude: -22.9667, longitude: -43.0167, radius: 300, status: "Ativo" },
        { id: 146, name: "Antonio César Fernandes da Rosa", type: "F", document: "164.504.507-20", contact: "Antonio César  - antonio.cesar.59@gmail.com - (21) 2704-8616 / (21) 8103-9308 / (21) 8372-3309 / (21) 2711-1922 / (21) 2648-9363", service: "Colaborador", address: "Icaraí - Niterói - RJ", latitude: -22.9042, longitude: -43.1057, radius: 300, status: "Ativo" },
        { id: 147, name: "Humberto Couri Guedes Laviola", type: "F", document: "039.339.286-48", contact: "Humberto - humberto.laviola@hotmail.com - (32) 98820-1722 / (32) 99135-9111 / (32) 99833-7550 / (32) 98456-4773", service: "Colaborador", address: "Coronel Izalino - Muriaé - MG", latitude: -20.8894519, longitude: -42.3412613, radius: 300, status: "Ativo" },
        { id: 148, name: "R. E. Reguladora Ltda", type: "J", document: "02.984.708/0001-50", contact: "Lazaro - lazaroww@hotmail.com - (48) 3206-3572 / (48) 9995-6104", service: "Colaborador", address: "Farquilhas  - São José - SC", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 149, name: "Luzio Aparecido da Silva", type: "F", document: "304.119.981-53", contact: "Lúzio - luz777luzio@hotmail.com;luzio.vistoriador@hotmail.com; luzio.vistoriador2021@gmail.com - (66) 99625-4559 / (66) 98107-0479", service: "Colaborador", address: "Sãio José I - Rondonopolis  - MT", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 150, name: "Tech Survey Vistorias Ltda", type: "J", document: "09.643.371/0001-66", contact: "Venício Martins  - venimar@terra.com.br - (47) 9609-8104 / (47) 8877-2020 / (47) 9106-2451 / (47) 9609 8104", service: "Colaborador", address: "Guanabara - Joinville - SC", latitude: -26.3222102, longitude: -48.8287441, radius: 300, status: "Ativo" },
        { id: 151, name: "B2B Assessoria e Inspeções de Seguros Ltda.", type: "J", document: "11.096.210/0001-85", contact: "Jose Antonio  - B2Breguladora@gmail.com - (16) 3376-1756 / (16) 98111-2999 / 89*13749", service: "Colaborador", address: "Centro - São Carlos - SP", latitude: -22.0220194, longitude: -47.8929316, radius: 300, status: "Ativo" },
        { id: 152, name: "Luiz Henrique Barboza de Lima -ME", type: "J", document: "16.689.816/0001-04", contact: "Luiz Henrique - luiz.procede@hotmail.com - (17) 99727-1713 / (17) 3423-3462 / (17) 98133-0513 / (17) 9727-1713 / (17) 8133-0513", service: "Colaborador", address: "Parque Residencial Santa Amélia - Votuporanga - SP", latitude: -20.396978, longitude: -49.974103, radius: 300, status: "Ativo" },
        { id: 153, name: "Luiz Gonzaga de Souza Machado Junior", type: "F", document: "672.754.000-71", contact: "Luiz Gonzaga  - luizgonzagamachado@hotmail.com - (21) 2453-0856 / (21) 98820-1680", service: "Colaborador", address: "Vila Valqueire - Rio de Janeiro - RJ", latitude: -22.8886093, longitude: -43.3657758, radius: 300, status: "Ativo" },
        { id: 154, name: "Rodrigo Frigeri Rodrigues", type: "F", document: "635.465.315-15", contact: "Rodrigo - rofri20092009@hotmail.com - (31) 99253-5117 / (31) 99616-0713", service: "Colaborador", address: "Novo Eldorado - Contagem - MG", latitude: -19.9328637, longitude: -44.0529176, radius: 300, status: "Ativo" },
        { id: 155, name: "Jailton dos Reis da Silva", type: "F", document: "274.117.025-87", contact: "Jailton - jailtonreis@ig.com.br - (71) 9975-1282", service: "Colaborador", address: "IAPI - Salvador - BA", latitude: -12.9528018, longitude: -38.4800883, radius: 300, status: "Ativo" },
        { id: 156, name: "Cesar Henrique Souza Barbosa", type: "F", document: "035.502.041-67", contact: "Cesar - cesar@excelencesrv.com.br; plantao24hs@excelencesrv.com.br - (65) 99920-6072 / (65) 99604-8846 / (65) 99975-3718", service: "Colaborador", address: "Parque das Américas - Lucas do Rio Verde - MT", latitude: -13.1050539, longitude: -55.907269, radius: 300, status: "Ativo" },
        { id: 157, name: "Alexssandro Ribeiro de Souza", type: "F", document: "073.823.947-00", contact: "Alexssandro Ribeiro - alexorson@hotmail.com;alex.sandro1977@gmail.com - (24) 98101-4031 / (24) 99917-9859 / (24) 98875-8553 / (24) 3324-0694", service: "Colaborador", address: "Jardim Santo Antônio - Barra Mansa - RJ", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 158, name: "Thiago Barbosa Vieira", type: "F", document: "095.611.817-89", contact: "Thiago Barbosa Vieira - es.serra@yahoo.com.br;filial.vitoria@icloud.com - (27) 999141404 / (27) 35337915 / (27) 30672694 / (27) 992850402 / (27) 993129661 / (27) 981042940", service: "Colaborador", address: "José de Anchieta - Serra - ES", latitude: -20.1953089, longitude: -40.2746322, radius: 300, status: "Ativo" },
        { id: 159, name: "José Sávio Oliveira Câmara Junior", type: "F", document: "037.064.823-47", contact: "Jose Savio Junior - sjvistorias@gmail.com - (85) 99606-9309 / (85) 98747-8106", service: "Colaborador", address: "Cidade dos Funcionários - Fortaleza - CE", latitude: -3.7947477, longitude: -38.4981434, radius: 300, status: "Ativo" },
        { id: 160, name: "Antonio Fernando C. Neres", type: "F", document: "012.115.691-52", contact: "Antonio Fernando  - fernando.vistoriador@hotmail.com; fernandojzr@hotmail.com - (66) 98115-1547 / (66) 3424-0231 / (66) 99617-3037", service: "Colaborador", address: "Cidade Salmen - Rondonópolis - MT", latitude: -16.4667205, longitude: -54.6509826, radius: 300, status: "Ativo" },
        { id: 161, name: "Marco Antonio de Oliveira", type: "F", document: "066.803.708-33", contact: "Marco Antonio - marcobanzai10@gmail.com - (11) 94218-9712 / (11) 98924-4597 / (11) 98737-2853", service: "Colaborador", address: "Parque Fernão Dias - Atibaia - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 162, name: "Ramos Delgado de Oliveira", type: "F", document: "011.182.806-60", contact: "Ramos D. Oliveira - rdoliveira2001@yahoo.com.br - (31) 99673-8934 / (31) 98782-4462 / (31) 99172-1025", service: "Colaborador", address: "Bom Jesus - Jaboticatubas - MG", latitude: -19.3997209, longitude: -43.7621238, radius: 300, status: "Ativo" },
        { id: 163, name: "Wescley dos Reis Silva", type: "F", document: "518.582.312-72", contact: "Wescley  - wescleysilva2@hotmail.com - (92) 3644-4921 / (92) 99502-5248 / (92) 99132-7628 / (92) 98236-8100 /  Janildo Marcos da Rocha - (92) 99482-5453", service: "Colaborador", address: "Coroado III - Manaus - AM", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 164, name: "Audacseg - Gestão e Agencias Reguladoras de Seguros Ltda", type: "J", document: "09.366.424/0001-49", contact: "Adenir  - assantos@audacseg.com.br  - (11) 4052-3020 / (11) 999708-834 / Fernandes  - acfernandes@audacseg.com.br  - (11) 4052-3000 / (11) 4052-3020", service: "Colaborador", address: "República - São Paulo - SP", latitude: -23.5453345, longitude: -46.6422571, radius: 300, status: "Ativo" },
        { id: 165, name: "Ezequiel Goveia dos Anjos", type: "F", document: "276.588.918-00", contact: "Ezequiel - ezequielnovamutum@gmail.com - (65) 99964-3639 / (65) 99667-4816 / Marcelo Leandro Geroldini - marcelogeroldini2013@gmail.com - (65) 99237-2594", service: "Colaborador", address: "Rota do Sol - Sorriso - MT", latitude: -12.5788934, longitude: -55.747156, radius: 300, status: "Ativo" },
        { id: 166, name: "Andre dos Santos da Silva Gomes", type: "F", document: "094.719.677-32", contact: "Andre - andressgomes29@gmail.com - (21) 99617-2531 / (21) 97954-5517 / (21) 96482-9420", service: "Colaborador", address: "Méier - Rio de Janeiro - RJ", latitude: -22.90173, longitude: -43.2797093, radius: 300, status: "Ativo" },
        { id: 167, name: "Hélio Paulo Rodrigues", type: "F", document: "008.594.888-88", contact: "Helio  - helio1526@yahoo.com.br - (11) 4666-7430 / (11) 99530-0228", service: "Colaborador", address: "Parque Assunção - Taboão da Serra - SP", latitude: -23.6038693, longitude: -46.7624173, radius: 300, status: "Ativo" },
        { id: 168, name: "Adriano Pinheiro", type: "F", document: "121.313.131-31", contact: "Adriano  - adriano_logos@hotmail.com - (41) 3434-3435 / (41) 97820-4616", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 169, name: "Marcimiano Moreira Feitosa", type: "F", document: "909.528.393-34", contact: "Marciamiano - marcimiano-feitosa@hotmail.com - (86) 99567-8383 / (86) 999818-8603 / (86) 99421-7576 / (86) 99505-3595", service: "Colaborador", address: "Angelim - Teresina - PI", latitude: -5.1818157, longitude: -42.7810193, radius: 300, status: "Ativo" },
        { id: 170, name: "Ilton de Oliveira", type: "F", document: "503.016.166-04", contact: "Ilton - iltonvistorias@gmail.com - (35) 99804-6615 / (35) 99118-6677 / (35) 3423-2951 / (35) 99959-2815", service: "Colaborador", address: "Saúde  - Pouso Alegre - MG", latitude: -22.2270753, longitude: -45.9302921, radius: 300, status: "Ativo" },
        { id: 171, name: "Milton Salani Filho - MEI", type: "J", document: "17.629.960/0001-18", contact: "Milton Salani - 3mreguladora@gmail.com - (17) 99680-6200", service: "Colaborador", address: "Ana Luiza - Fernandópolis - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 172, name: "Kleber Alex Saó", type: "F", document: "007.598.039-86", contact: "Kleber Alex Saó - kleberalex@gmail.com - (47) 98806-9516 / (47) 3325-5531 / (47) 98484-9516", service: "Colaborador", address: "Salto Norte - Blumenau - SC", latitude: -26.8704796, longitude: -49.1002688, radius: 300, status: "Ativo" },
        { id: 173, name: "Fernando Cesar Silva", type: "F", document: "748.331.899-68", contact: "Fernando - fernandocesar_silva@hotmail.com - (18) 98124-7795 / (17) 98140-7676 / (17) 3364-6288", service: "Colaborador", address: "Boa Vista - São José do Rio Preto - SP", latitude: -20.8024351, longitude: -49.3853446, radius: 300, status: "Ativo" },
        { id: 174, name: "Fabrício Guimarães Cardoso", type: "F", document: "023.043.109-74", contact: "Fabrício  - fg.cardoso@hotmail.com; brazilsouth@terra.com.br; fg.cardoso@terra.com.br - (41) 99616-9648 / (41) 3424-0168 / (41) 3424-0168", service: "Colaborador", address: "João Gualberto - Paranaguá - PR", latitude: -25.5163894, longitude: -48.5095877, radius: 300, status: "Ativo" },
        { id: 175, name: "Alixandre Barbosa de Santana", type: "F", document: "008.284.501-88", contact: "Alixandre - alixandresantana2@hotmail.com; alexsantanaprestador@outlook.com - (63) 99226-6488 / (63) 3415-3368 / (63) 99959-4167 / (63) 98147-0015 / (63) 99239-4344 / (63) 98429-3145 / Alex Barbosa Santana - alexsantanaprestador@outlook.com - (63) 992218521 / (63) 98428-2703 / (63) 98134-7447 / (63) 99949-0145", service: "Colaborador", address: "Noroeste - Araguaína - TO", latitude: -7.1805905, longitude: -48.210765, radius: 300, status: "Ativo" },
        { id: 176, name: "Renato Freitas", type: "F", document: "111.111.111-11", contact: "", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 177, name: "Eduardo Vicente Macedo Neto", type: "F", document: "154.279.428-58", contact: "Eduardo Vicente - eduardo.vistoria@outlook.com - (13) 99707-8289 / (13) 38642922", service: "Colaborador", address: "Vila Prado - Itapetininga - SP", latitude: -23.5647707, longitude: -48.0297813, radius: 300, status: "Ativo" },
        { id: 178, name: "Willian Peter da Costa", type: "F", document: "020.062.581-09", contact: "Willian - willian24hs@hotmail.com - (65) 99614-7213", service: "Colaborador", address: "Cidade Nova - Lucas do Rio Verde - MT", latitude: -13.0675063, longitude: -55.910284, radius: 300, status: "Ativo" },
        { id: 179, name: "Sebastião Tarifa Gonçalves", type: "F", document: "078.563.328-67", contact: "Sebastião - matematicotarifa@hotmail.com - (67) 99653-0433 / (67) 98110-5845", service: "Colaborador", address: "Centro - Três Lagoas - MS", latitude: -20.7885849, longitude: -51.7081018, radius: 300, status: "Ativo" },
        { id: 180, name: "Willian Alves de Oliveira", type: "F", document: "050.465.869-75", contact: "Willian - wr.vistorias@gmail.com - (27) 99786-7472 / (27) 99787-2023", service: "Colaborador", address: "Praia de Itaparica - Vila Velha - ES", latitude: -20.3675227, longitude: -40.3020286, radius: 300, status: "Ativo" },
        { id: 181, name: "Anderson Carlos de Oliveira Vieira", type: "F", document: "729.693.771-87", contact: "Anderson - carlos.vieira18@hotmail.com; andersonperito@outlook.com - (65) 99613-7098 / (65) 99984-0304 / (66) 99983-7604 / (65) 99203-1998", service: "Colaborador", address: "Jardim Presidente I - Cuiabá - MT", latitude: -15.6449574, longitude: -56.0264843, radius: 300, status: "Ativo" },
        { id: 182, name: "Mário Sérgio de Souza", type: "F", document: "875.317.479-87", contact: "Mario - mariosouzas@yahoo.com.br ; mariosouza30082011@gmail.com - (41) 3699-4661 / (41) 99114-0324 / (41) 98407-5075 / (41) 99732-8669", service: "Colaborador", address: "Jardim Monte Santo - Almirante Tamandaré - PR", latitude: -25.3144662, longitude: -49.2829444, radius: 300, status: "Ativo" },
        { id: 183, name: "Hugo Morais da Silva", type: "F", document: "830.687.833-72", contact: "Hugo - morais.seguros1000@gmail.com - (88) 98106-6680 / (88) 3571-9075 / (88) 99265-3035 / (88) 99634-8012 / (88) 98813-0307", service: "Colaborador", address: "Lagoa Seca - Juazeiro do Norte - CE", latitude: -7.2478073, longitude: -39.3196904, radius: 300, status: "Ativo" },
        { id: 184, name: "Cristian Junior Gabriel", type: "F", document: "056.524.529-51", contact: "Cristian - cristiangabriel2013@hotmail.com - (47) 3653-1461 / (49) 98425-6534 / (49) 99187-8953", service: "Colaborador", address: "Centro - Santa Cecília - SC", latitude: -26.9624555, longitude: -50.4189438, radius: 300, status: "Ativo" },
        { id: 185, name: "Luciano Vieira", type: "F", document: "858.881.416-15", contact: "Luciano  - lucianosinistro@gmail.com - (16) 99217-9124 / (16) 98258-7258 / (16) 99611-7419", service: "Colaborador", address: "Ipiranga - Ribeirão Preto - SP", latitude: -21.1554842, longitude: -47.8188538, radius: 300, status: "Ativo" },
        { id: 186, name: "Jose Osny Pereira", type: "F", document: "131.313.131-36", contact: "Jose Osny Pereira  - falcaovistorias@formatto.com.br  - (49) 99117-4267 / (49) 99920-0944", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 187, name: "Sergio Henrique Kobayashi", type: "F", document: "311.106.778-55", contact: "Segio Henrique - sergioreguladorsp@gmail.com - (16) 99334-0374 / (16) 98207-6853", service: "Colaborador", address: "Centro - Promissão - SP", latitude: -23.7022502, longitude: -46.5917823, radius: 300, status: "Ativo" },
        { id: 188, name: "Adriano Lutkenhaus", type: "F", document: "859.008.506-68", contact: "Adriano Lutkenhaus - contatoadlut@gmail.com - (31) 99752-9694 / (38) 99266-2246", service: "Colaborador", address: "Nova Vista - Belo Horizonte - MG", latitude: -19.8880676, longitude: -43.8980299, radius: 300, status: "Ativo" },
        { id: 189, name: "Fernando Luís da Costa Alves", type: "F", document: "036.346.469-77", contact: "Fernando Luís - fernandoalves_21@hotmail.com - (65) 98148-2826 / (65) 99992-5897 / (65) 99647-9792", service: "Colaborador", address: "Jardim Carlifórnia - Cuiabá - MT", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 190, name: "Ronirey Peixoto Eleoterio", type: "F", document: "027.663.186-23", contact: "Ronirey Peixoto Eleoterio - ronirey.eleoterio@jbs.com.br; ronirey12@hotmail.com - (32) 3721-6039 / (32) 98804-6039", service: "Colaborador", address: "Centro - Muriaé - MG", latitude: -21.132418, longitude: -42.358276, radius: 300, status: "Ativo" },
        { id: 191, name: "Wagner Flávio Rabelo Lote", type: "F", document: "686.242.636-20", contact: "Wagner - wagnerlott@hotmail.com - (33) 3273-2791 / (33) 3272-6533 / (33) 98853-0515", service: "Colaborador", address: "Jardim Atalaia - Governador Valadares - MG", latitude: -18.9127737, longitude: -41.9463066, radius: 300, status: "Ativo" },
        { id: 192, name: "Fernando Campos Mormul", type: "F", document: "032.000.721-99", contact: "Fernando Campos Mormul - fcamposmormul@gmail.com - (65) 99907-1009 / (65) 98135-4417 / Kelly Zerbinate  - (65) 99981-1009 / Rogerio Mocelim - (65) 99962-9297", service: "Colaborador", address: "Jardim das Palmeiras - Cuiabá - MT", latitude: -15.6252188, longitude: -56.0487043, radius: 300, status: "Ativo" },
        { id: 193, name: "Claudio Geraldo Oliveira", type: "F", document: "458.698.556-91", contact: "Claudio Geraldo Oliveira  - cgoliveira@outlook.com.br - (47) 3366-7525 / (47) 99988-3475 / (47) 99641-8922 / (47) 99976-7059", service: "Colaborador", address: "Vila Real - Balneário Camboriú - SC", latitude: -27.0085362, longitude: -48.6287662, radius: 300, status: "Ativo" },
        { id: 194, name: "Ubirajara José Marques Junior", type: "F", document: "021.927.295-61", contact: "Ubirajara - perito_marques@outlook.com - (21) 3331-8161 / (21) 3249-9378 / (21) 98853-7019 / (21) 7809-8619 / 124*79769", service: "Colaborador", address: "Realengo - Rio de Janeiro - RJ", latitude: -22.8772743, longitude: -43.4301032, radius: 300, status: "Ativo" },
        { id: 195, name: "Alessandro Max de Carvalho Souza", type: "F", document: "805.166.885-53", contact: "Alessandro Max de Carvalho Souza - (71) 99277-4949 / (71) 99916-0680", service: "Colaborador", address: "Canabrava - Salvador - BA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 196, name: "Ara Guincho Serviços Ltda - ME", type: "J", document: "17.160.067/0001-96", contact: "Ara Guincho - jmregu@superig.com.br - (71) 8296-4584", service: "Colaborador", address: "Pintangueira  - Lauro de Freitas - BA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 197, name: "Walter Lopes da Rocha", type: "F", document: "363.895.957-00", contact: "Walter - walter_lopes@hotmail.com - (21) 98107-6523 / (21) 2610-4065", service: "Colaborador", address: "Icaraí - Niterói - RJ", latitude: -22.9042, longitude: -43.1057, radius: 300, status: "Ativo" },
        { id: 198, name: "Gabriel Romário Sampaio Silva", type: "F", document: "042.553.261-50", contact: "Gabriel - acionamentos@regularbr.com.br; regular@regularbr.com.br; gabriel@regularbr.com.br; hugo@regularbr.com.br - (66) 99933-7719 / (66) 99234-8383 / (66) 92396101", service: "Colaborador", address: "Parque Sagrada Família - Rondonópolis - MT", latitude: -16.4778943, longitude: -54.5971761, radius: 300, status: "Ativo" },
        { id: 199, name: "CM Serviços de Regulação de Sinistros", type: "J", document: "10.626.763/0001-04", contact: "Carlos Ulisses Lima Macedo - carlos.cmreguladora@gmail.com; cmreguladora@gmail.com; alisson.cmreguladora@gmail.com - (63) 99966-6745 / (63) 98111-1229 / (63) 99241-0220 / (63) 99107-3779 / Flavio Alves Braga - (63) 99966-6745 / Carlito Vieira Cardoso - (63) 99241-0220 / Antonio Carlos Rodrigues da Silva - (63) 98111-1229 / André Carlos Rodrigues da Silva - (63) 98111-1229 / João Francisco da Silva - (63) 98470-2736", service: "Colaborador", address: "Setor Central - Araguaína - TO", latitude: -16.6170513, longitude: -49.3920641, radius: 300, status: "Ativo" },
        { id: 200, name: "Danilo Dedini Gonçalves", type: "F", document: "296.419.448-35", contact: "Danilo Dedini - danilo.dedinijs@gmail.com - (11) 2282-1711 / (11) 97464-7005 / (35) 24*25175", service: "Colaborador", address: "Cidade Tiradentes - São Paulo - SP", latitude: -23.5801711, longitude: -46.3970559, radius: 300, status: "Ativo" },
        { id: 201, name: "Wellington Lopes Faria", type: "F", document: "036.744.181-00", contact: "Wellington Lopes Faria  - (66) 98146-2677 / (66) 99906-3927 / Divino  - divinorondon@hotmail.com - (66) 98123-1351 / (66) 99642-5830", service: "Colaborador", address: "Jardim Morumbi - Rondonópolis - MT", latitude: -16.4758657, longitude: -54.6597174, radius: 300, status: "Ativo" },
        { id: 202, name: "Apoio Consultoria Técnica de Seguros Ltda - ME", type: "J", document: "01.207.169/0001-80", contact: "Ariovaldo - apoioseguros@uol.com.br - (19) 99826-2523 / (19) 3301-7347", service: "Colaborador", address: "Paulicéia - Piracicaba - SP", latitude: -22.7491928, longitude: -47.6478432, radius: 300, status: "Ativo" },
        { id: 203, name: "Loenir Rokue de Matos", type: "J", document: "23.782.904/0001-11", contact: "Leonir R. Matos  - grupogalodepedra@gmail.com; leomatos33@hotmail.com - (65) 99607-0776 / (65) 98131-1433", service: "Colaborador", address: "CPA III Setor 03 - Cuiabá - MT", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 204, name: "Crawford Brasil", type: "J", document: "43.193.531/0001-50", contact: "Guilherme Cheracomo / Cesar Alves - marineinternacional@crawfordbrasil.com.br; marine.inter@crawfordbrasil.com.br; rodoviario@crawfordbrasil.com.br; analistas.rodoviario@crawfordbrasil.com.br; guilherme.cheracomo@crawfordbrasil.com.br; cesar.alves@crawfordbrasil.com.br - 08007746060 / (11) 3879-7593 / (11) 3879-3879 / Guilherme - guilherme.cheracomo@crawfordbrasil.com.br - (11) 3879-7593 / Aviso de Sinistro - rodoviario@crawfordbrasil.com.br; analistas.rodoviario@crawfordbrasil.com.br - 0800-774-6060 / Rodoviario - rodoviario@crawfordbrasil.com.br", service: "Colaborador", address: "Chácara Santo Antônio (Zona Leste) - São Paulo - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 205, name: "Luciano Martins Coelho", type: "F", document: "154.058.168-33", contact: "Luciano - lucianocoelho.regulador@gmail.com - (19) 99787-8019 / (19) 3585-4915", service: "Colaborador", address: "Porto Belo I - Porto Ferreira - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 206, name: "Ana Caroline Souza Freitas", type: "J", document: "21.266.146/0001-53", contact: "Ana Carolina - freitasprontaresposta.ba@gmail.com - (77) 3426-7499 / (77) 99135-0100 / (71) 98684-0100 / (71) 99166-0074", service: "Colaborador", address: "Brasil  - Vitória da Conquista  - BA", latitude: -14.8570284, longitude: -40.8544709, radius: 300, status: "Ativo" },
        { id: 207, name: "JC dos Santos - Pericia e Avaliação de seguros - ME", type: "J", document: "23.293.460/0001-50", contact: "Jeison Campos - jeisoncampos@hotmail.com - (92) 99525-1130 / (92) 99254-0531", service: "Colaborador", address: "Lírio do Vale - Manaus - AM", latitude: -3.0774712, longitude: -60.0716185, radius: 300, status: "Ativo" },
        { id: 208, name: "Ulisses Andrews da Silva", type: "F", document: "055.005.484-76", contact: "Ulisses  - ulissesauditoria14@gmail.com - (82) 98822-3063 / (82) 99649-3134 / (82) 3359-0501", service: "Colaborador", address: "Trapiche da Barra - Maceió - AL", latitude: -9.6716977, longitude: -35.7592837, radius: 300, status: "Ativo" },
        { id: 209, name: "Fabio Fernando Vilarins Carvalho", type: "F", document: "026.470.884-97", contact: "Fabio Fernando - fabiofvcarvalho@gmail.com - (81) 98122-9984 / (82) 99992-9984", service: "Colaborador", address: "Poço - Maceió - AL", latitude: -9.6588199, longitude: -35.7217106, radius: 300, status: "Ativo" },
        { id: 210, name: "Thyago Henrique Gomez Chabloz", type: "F", document: "049.997.504-90", contact: "Thyago Henrique Gomes Chabloz - thyagochabloz@yahoo.com.br - (19) 98144-2999 / (81) 3075-2014 / (81) 98730-8490 / (81) 99912-2999", service: "Colaborador", address: "Candeias - Jaboatão dos Guararapes - PE", latitude: -8.1960289, longitude: -34.9291341, radius: 300, status: "Ativo" },
        { id: 211, name: "Alexandre Pereira Bueno Marques", type: "F", document: "155.827.398-07", contact: "Alexandre Pereira Bueno Marques - alexpbmarques@hotmail.com - (86) 98169-6694", service: "Colaborador", address: "Nossa Senhora das Graças - Teresina - PI", latitude: -5.1001345, longitude: -42.8046978, radius: 300, status: "Ativo" },
        { id: 212, name: "João Claudio", type: "F", document: "507.437.677-72", contact: "João Claudio - joao.claudio@jcsurveyors.com.br; jcsurveyors@jcsurveyors.com.br - (41) 99161-2378", service: "Colaborador", address: "Paranaguá - PR", latitude: -25.5148822, longitude: -48.5226695, radius: 300, status: "Ativo" },
        { id: 213, name: "Edson Pinheiro dos Santos", type: "F", document: "065.119.375-34", contact: "Edson - pinheiroo47@bol.com.br; jeseguros@yahoo.com.br - (71) 99905-2829", service: "Colaborador", address: "Vila Laura - Salvador - BA", latitude: -12.9700833, longitude: -38.4879687, radius: 300, status: "Ativo" },
        { id: 214, name: "Marcio Rafael Gouvea", type: "F", document: "097.730.798-05", contact: "Marcio - gouvea71@hotmail.com - (13) 97404-4727 / 45*14*8 / (13) 3461-4117", service: "Colaborador", address: "Vila Nossa Senhora de Fátima - São Vicente - SP", latitude: -23.6436072, longitude: -46.8093989, radius: 300, status: "Ativo" },
        { id: 215, name: "SA Regulação de Sinistro Ltda - ME", type: "J", document: "24.427.275/0001-74", contact: "Sara Simoni Zamboski - s.zamboski@gmail.com - (16) 3524-2367 / (16) 99620-4545 / (16) 99367-5995 / (16) 98172-1628 / Andre - (16) 99640-4390 / Cesar Henrique (369.550.848-52) / Letecia Rossi (363.116.278-25) - (16) 99171-1501 / (16) 98107-9774 / Felipe Rossi Saraiva (384.461.218-16) / Diego Rocha (405.847.248-02) / Michel F. de Godoy (344.365.178-02)", service: "Colaborador", address: "Jardim Primeiro de Maio - Sertãozinho - SP", latitude: -21.1218853, longitude: -47.9983606, radius: 300, status: "Ativo" },
        { id: 216, name: "JC - SURVEYORS - SERV. INSP. PORTUARIOS LTDA - ME", type: "J", document: "18.299.482/0001-98", contact: "João Claudio  - joao.claudio@jcsurveyors.com.br; jcsurveyors@jcsurveyors.com.br - (41) 99161-2378 / Carla  - jcsurveyors@jcsurveyors.com.br", service: "Colaborador", address: "Jardim Samambaia - Paranaguá - PR", latitude: -25.5570127, longitude: -48.5592265, radius: 300, status: "Ativo" },
        { id: 217, name: "Serra e Company", type: "F", document: "089.563.338-82", contact: "Liberação ", service: "Colaborador", address: "Parque Fernanda - São Paulo - SP", latitude: -23.6767146, longitude: -46.7939672, radius: 300, status: "Ativo" },
        { id: 218, name: "Multi Inspeções Ltda - ME", type: "J", document: "23.305.317/0001-31", contact: "Carlos Augusto - augusto@multinspecoes.com  - (51) 98293-2313 / (51) 3115-0755 / carlos Augusto Baumhardt - augusto@multinspecoes.com  - (51) 99988-1242", service: "Colaborador", address: "São José - Canoas - RS", latitude: -29.8841276, longitude: -51.1721746, radius: 300, status: "Ativo" },
        { id: 219, name: "Ana Gorete Gonçalves de Lima", type: "F", document: "309.085.312-49", contact: "Ana Gorete - regsinistros@hotmail.com - (92) 99334-3702 / (92) 98269-7237 / Jôsy Salles - (92) 99200-8705 / Mireia Guimarães - (92) 99115-8255", service: "Colaborador", address: "Nova Esperança II - Manaus - AM", latitude: -3.0839519, longitude: -60.0593382, radius: 300, status: "Ativo" },
        { id: 220, name: "Claudio Tuiuti Tavares da Silva Neto", type: "F", document: "793.200.585-04", contact: "Claudio Tuiuti  - claudiotuiuti@gmail.com - (79) 99955-0402 / (71) 98768-04702", service: "Colaborador", address: "Aruana  - Aracaju - SE", latitude: -11.0117971, longitude: -37.0832881, radius: 300, status: "Ativo" },
        { id: 221, name: "Carlos Fernandes Daniel", type: "J", document: "23.739.185/0001-56", contact: "Carlos Fernandes  - cfd.survey@gmail.com - (13) 99673-2461 / (13) 3307-9816 / (13) 98165-0247", service: "Colaborador", address: "José Menino - Santos - SP", latitude: -23.9667592, longitude: -46.3496644, radius: 300, status: "Ativo" },
        { id: 222, name: "Bruno Bastazini Kaihara", type: "F", document: "038.737.291-13", contact: "Bruno - bkaihara@hotmail.com - (67) 3253-4346 / (67) 3346-4902 / (67) 99887-0447 / (67) 99145-4533 / (67) 99613-4556", service: "Colaborador", address: "Tiradentes - Campo Grande - MS", latitude: -20.479092, longitude: -54.5719673, radius: 300, status: "Ativo" },
        { id: 223, name: "Ricardo Mutsuhiko Kaihara", type: "F", document: "584.398.549-00", contact: "Ricardo - rkaihara@hotmail.com - (67) 3253-4346 / (67) 3346-4902 / (67) 99922-4556 / (67) 99218-4449 / (67) 99613-4556", service: "Colaborador", address: "Tiradentes - Campo Grande - MS", latitude: -20.479092, longitude: -54.5719673, radius: 300, status: "Ativo" },
        { id: 224, name: "Fábio da Costa Cacho", type: "F", document: "637.462.201-49", contact: "Fabio - fabiocosta_vistoriador@hotmail.com - (67) 99630-6014 / Fábio - regentefabiocosta@hotmail.com - (67) 3397-0002 / (67) 3346-4902 / (67) 99630-6014 / (67) 99296-3745 / (67) 98479-1233", service: "Colaborador", address: "Jardim Paulo Coelho Machado - Campo Grande - MS", latitude: -20.5519358, longitude: -54.6047984, radius: 300, status: "Ativo" },
        { id: 225, name: "Jilvan Souza Bessa", type: "F", document: "251.087.005-04", contact: "Jilvan - jilvan.bessa@bol.com.br - (71) 3246-4197 / (71) 99643-2525 / (71) 99220-1939", service: "Colaborador", address: "Jardim Santo Inácio - Salvador - BA", latitude: -12.9293279, longitude: -38.4608991, radius: 300, status: "Ativo" },
        { id: 226, name: "Geovana Gabriela Sampaio Silva", type: "F", document: "051.979.061-89", contact: "Geovana - ggsampaio@gmail.com - (66) 99614-1817", service: "Colaborador", address: "Francisca Garcete - Rondonópolis - MT", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 227, name: "Bruno Eduardo Dutra Ribeiro", type: "F", document: "001.329.670-14", contact: "Bruno - b_dutra@hotmail.com; bru.dutra@gmail.com - (54) 99914-4170 / (54) 99696-7557 / (54) 98435-6069", service: "Colaborador", address: "Centro - Marcelino Ramos - RS", latitude: -27.5023476, longitude: -51.9025341, radius: 300, status: "Ativo" },
        { id: 228, name: "Adilo Hollerweger", type: "F", document: "463.448.290-87", contact: "Adilo - adi.lo11@hotmail.com; adilo1969@gmail.com - (54) 99909-7093 / (54) 3372-1367", service: "Colaborador", address: "Centro - Marcelino Ramos - RS", latitude: -27.5023476, longitude: -51.9025341, radius: 300, status: "Ativo" },
        { id: 229, name: "Matheus Salvi", type: "F", document: "001.744.650-33", contact: "Matheus - salvimatheus@hotmail.com - (54) 3372-1091 / (54) 98436-2737", service: "Colaborador", address: "Centro - Marcelino Ramos - RS", latitude: -27.5023476, longitude: -51.9025341, radius: 300, status: "Ativo" },
        { id: 230, name: "Expertise Reguladora e Peritagem de Sinistros Ltda.", type: "J", document: "26.127.347/0001-93", contact: "Plantão 24H - plantao@expertisereguladora.com - (51) 99590-2002 / (51) 99641-6756 / Gabriel Walter Mauss dos Santos - gabriel@expertisereguladora.com - (51) 996416756 / Cássio Mauss dos Santos - cassiomauss@gmail.com - (51) 99590-2002", service: "Colaborador", address: "Picada Verão - Sapiranga - RS", latitude: -29.570249, longitude: -51.0337478, radius: 300, status: "Ativo" },
        { id: 231, name: "Lucas Cassol Gonçalves", type: "F", document: "010.392.920-70", contact: "Clovis  - cassiomauss@gmail.com;  - (51) 99590-3173", service: "Colaborador", address: "Santana - Porto Alegre - RS", latitude: -30.0488788, longitude: -51.2047986, radius: 300, status: "Ativo" },
        { id: 232, name: "Carlos Henrique Rossi", type: "F", document: "369.550.848-52", contact: "Carlos Henrique Rossi - dro.oliveira@outlook.com - (16) 3945-0587 / (16) 99783-2688", service: "Colaborador", address: "Jardim Primeiro de Maio - Sertãozinho - SP", latitude: -21.1218853, longitude: -47.9983606, radius: 300, status: "Ativo" },
        { id: 233, name: "Felipe Saraiva", type: "F", document: "384.461.218-16", contact: "Felipe Saraiva - fesaraiva06@gmail.com - (16) 3942-2497 / (16) 99228-7728", service: "Colaborador", address: "Cohab 3 - Sertãozinho - SP", latitude: -21.1319835, longitude: -48.0154457, radius: 300, status: "Ativo" },
        { id: 234, name: "Michel Floriano de Godoy", type: "F", document: "344.365.178-02", contact: "Michel Floriano de Godoy - michelfgodoy@yahoo.com.br - (16) 99161-8820 / (16) 99700-4765", service: "Colaborador", address: "Nassim Mamed - Sertãozinho - SP", latitude: -21.1183504, longitude: -47.9988155, radius: 300, status: "Ativo" },
        { id: 235, name: "Diego Rocha de Oliveira", type: "F", document: "405.847.248-02", contact: "Diego Rocha de Oliveira - dro.oliveira@outlook.com - (16) 99622-4439 / (16) 99247-5627", service: "Colaborador", address: "São João - Sertãozinho - SP", latitude: -21.1424679, longitude: -48.0032814, radius: 300, status: "Ativo" },
        { id: 236, name: "Leticia Rossi Saraiva", type: "F", document: "363.116.278-25", contact: "Leticia Rossi Saraiva - letysaraiva@gmail.com - (16) 99640-4390 / (16) 99171-1501", service: "Colaborador", address: "Cohab 3 - Sertãozinho - SP", latitude: -21.1319835, longitude: -48.0154457, radius: 300, status: "Ativo" },
        { id: 237, name: "Jebson Rodrigues Vieira", type: "F", document: "515.843.102-78", contact: "Jebson - jebsonrodrigues@hotmail.com - (91) 98395-7513", service: "Colaborador", address: "Centro - Ananindeua  - PA", latitude: -1.3660352, longitude: -48.3752442, radius: 300, status: "Ativo" },
        { id: 238, name: "Rogério Santos Augusto Puga", type: "F", document: "028.203.107-37", contact: "Rogério Puga  - reguladorasinistroseguros@gmail.com - (21) 99275-3675 / (21) 2147-0750", service: "Colaborador", address: "Oswaldo Cruz - Rio de Janeiro - RJ", latitude: -22.8705266, longitude: -43.350194, radius: 300, status: "Ativo" },
        { id: 239, name: "Marcos Martins de Abreu", type: "F", document: "025.755.046-19", contact: "Marcos  - peritobhz@gmail.com - (31) 98436-3790 / (31) 3397-7553 / (31) 99399-3742 / (31) 987456075", service: "Colaborador", address: "Sapucaia - Contagem - MG", latitude: -19.9141053, longitude: -44.12536, radius: 300, status: "Ativo" },
        { id: 240, name: "Rafael Gomes Campos", type: "F", document: "015.747.376-78", contact: "Rafael - rafaelcamposgv@hotmail.com - (33) 98895-7914", service: "Colaborador", address: "Ilha dos Araújos - Governador Valadares - MG", latitude: -18.867693, longitude: -41.9445857, radius: 300, status: "Ativo" },
        { id: 241, name: "Robson Douglas de Paulo", type: "F", document: "252.985.148-47", contact: "Robson - robsond102@gmail.com - (21) 96948-2424 / (21) 3497-4013", service: "Colaborador", address: "Recreio dos Bandeirantes - Rio de Janeiro - RJ", latitude: -23.0185151, longitude: -43.4634021, radius: 300, status: "Ativo" },
        { id: 242, name: "Sergio Miyachi Moraes", type: "F", document: "520.349.412-68", contact: "Sérgio - s.miyachi@hotmail.com - (92) 99142-3775", service: "Colaborador", address: "Tarumã-Açu - Manaus - AM", latitude: -2.9762708, longitude: -60.0702231, radius: 300, status: "Ativo" },
        { id: 243, name: "Luciano da Matta Marques", type: "F", document: "162.325.238-57", contact: "luciano da matta marques - lucianomatta75@gmail.com - (13) 99144-3529 / (13) 3302 0622", service: "Colaborador", address: "Alemoa - santos - SP", latitude: -23.9257374, longitude: -46.373556, radius: 300, status: "Ativo" },
        { id: 244, name: "Welton Fabio Domingos", type: "F", document: "038.432.816-45", contact: "Welton Fabio Domingos - welton.wreguladora@gmail.com - (32) 99807-5586 / (32) 98857-7022 / (32) 99822-3944", service: "Colaborador", address: "Centro - Leopoldina - MG", latitude: -21.5334365, longitude: -42.6386938, radius: 300, status: "Ativo" },
        { id: 245, name: "Fabiano Deniz Santos", type: "F", document: "788.332.565-53", contact: "Fabiano - fabianodenizba@hotmail.com; fabianodenizbahia@gmail.com - (77) 99116-3348 / (77) 99108-6398", service: "Colaborador", address: "Candeias - Vitória da Conquista - BA", latitude: -14.8685133, longitude: -40.8137045, radius: 300, status: "Ativo" },
        { id: 246, name: "Marcelo Marques de Pontes", type: "F", document: "114.714.778-78", contact: "Marcelo - marques.rgt@bol.com.br - (13) 98112-1560 / (13) 98154-4667", service: "Colaborador", address: "Jardim São Conrado - Registro - SP", latitude: -24.4936541, longitude: -47.8691009, radius: 300, status: "Ativo" },
        { id: 247, name: "Marcos Paulo Sarmento da Cunha", type: "F", document: "289.795.278-45", contact: "Marcos - m_paulo23@hotmail.com; preserva.assessoria@gmail.com - (85) 99678-0434", service: "Colaborador", address: "José de Alencar - Fortaleza - CE", latitude: -3.8100084, longitude: -38.4726224, radius: 300, status: "Ativo" },
        { id: 248, name: "José Rinaldo da Silva Melo", type: "F", document: "008.223.184-23", contact: "José Rinaldo - rinaldo.mello@gmail.com - (82) 98837-8637", service: "Colaborador", address: "Santa Amélia - Maceió - AL", latitude: -9.5885348, longitude: -35.7752337, radius: 300, status: "Ativo" },
        { id: 249, name: "Thiago Coelho da Silva", type: "F", document: "280.418.788-81", contact: "Thiago - thig1980@gmail.com - 35*87*72490 / (11) 2212-0278 / (11) 94745-5545", service: "Colaborador", address: "São Paulo  - SP", latitude: -23.5506507, longitude: -46.6333824, radius: 300, status: "Ativo" },
        { id: 250, name: "Oliveira & Abreu Ltda", type: "J", document: "19.633.888/0001-28", contact: "Oliveira & Abreu Ltda - (69) 33224233", service: "Colaborador", address: "RO - Vilhena  - RO", latitude: -12.3912204, longitude: -60.7715506, radius: 300, status: "Ativo" },
        { id: 251, name: "Jailson Silva Guimarães", type: "F", document: "481.438.803-97", contact: "Jailson Silva - jailsonsilva41.js@gmail.com; thejailson@hotmail.com - (86) 98863-2750 / (86) 99976-9572 / (86) 99938-2540 / (86) 99498-0680", service: "Colaborador", address: "Teresina  - PI", latitude: -5.0874608, longitude: -42.8049571, radius: 300, status: "Ativo" },
        { id: 252, name: "Lutterbach & Rosa - Vistorias e Regulações de Sinistros Ltda - ME", type: "J", document: "23.559.038/0001-02", contact: "Antonio Cesar  - cesar.vistoriair@gmail.com - (21) 98103-9308 / (21) 2711-1922", service: "Colaborador", address: "Icaraí - Niterói - RJ", latitude: -22.9042, longitude: -43.1057, radius: 300, status: "Ativo" },
        { id: 253, name: "MARCELO TADEU MORETTI - ME", type: "J", document: "08.870.904/0001-80", contact: "Marcelo Moretti - moretti.inpecoes@gmail.com - (81) 99903-0544 / (81) 3096-0027", service: "Colaborador", address: "Candeias - Jaboatão dos Guararapes - PE", latitude: -8.1960289, longitude: -34.9291341, radius: 300, status: "Ativo" },
        { id: 254, name: "Marcelo Prata Cestarolli", type: "F", document: "152.548.618-78", contact: "Marcelo - marcelo.cestarolli@gmail.com - (11) 94764-3483", service: "Colaborador", address: "Vila Moraes - São Paulo - SP", latitude: -23.5809902, longitude: -46.1795934, radius: 300, status: "Ativo" },
        { id: 255, name: "João Batista Prates Peralta", type: "F", document: "921.644.800-82", contact: "João - joaopratesperalta@gmail.com - (51) 98156-6245 / (51) 99507-1839 / (51) 3207-9845", service: "Colaborador", address: "Boa Vista - Porto Alegre - RS", latitude: -30.0247805, longitude: -51.1745238, radius: 300, status: "Ativo" },
        { id: 256, name: "Cristiane de Jesus Souza Villegas", type: "F", document: "638.729.002-34", contact: "Cristiane  - csj.villegas@uol.com.br - (68) 98105-2824", service: "Colaborador", address: "Vila Carrão - São Paulo - SP", latitude: -23.5498671, longitude: -46.5385802, radius: 300, status: "Ativo" },
        { id: 257, name: "Mitsui Sumitomo Seguros S/A", type: "J", document: "33.016.221/0001-07", contact: "4 - 5645645", service: "Colaborador", address: "Cerqueira César - São Paulo - SP", latitude: -23.0353135, longitude: -49.1650519, radius: 300, status: "Ativo" },
        { id: 258, name: "Osmar Francisco da Silva", type: "F", document: "060.069.114-42", contact: "MARIO - (81) 984121122", service: "Colaborador", address: "JOÃO PESSOA PARAIBA - JOÃO PESSOA PARAIBA - PB", latitude: -7.1519327, longitude: -34.8523098, radius: 300, status: "Ativo" },
        { id: 259, name: "Marcelo Henrique Salazar", type: "F", document: "026.078.367-60", contact: "Marcelo - marceloauditor74@gmail.com - (21) 99741-5826 / (21) 98105-4569 / (21) 3040-4196", service: "Colaborador", address: "Oswaldo Cruz - Rio de Janeiro - RJ", latitude: -22.8705266, longitude: -43.350194, radius: 300, status: "Ativo" },
        { id: 260, name: "Rafael Vinicius de Souza", type: "F", document: "082.045.246-76", contact: "Rafael Vinicius de Souza - rafael.vistoriadorbhz@gmail.com - (31) 99695-4732 / (31) 99458-9868 / Mateus de Souza - (31) 98869-7385", service: "Colaborador", address: "Sapucaia II - Contagem - MG", latitude: -19.9124142, longitude: -44.1275983, radius: 300, status: "Ativo" },
        { id: 261, name: "Amarildo de Souza", type: "F", document: "026.426.346-47", contact: "Amarildo de Souza - amarildo.de.souza@hotmail.com - (31) 99117-2250 / (31) 99527-0252", service: "Colaborador", address: "Parque das Acácias - Betim - MG", latitude: -19.9370193, longitude: -44.1273342, radius: 300, status: "Ativo" },
        { id: 262, name: "Diego Pinheiro Marchezini", type: "F", document: "067.555.796-88", contact: "Diego Pinheiro Marchezini - diegomarchezini1@hotmail.com; diegomarchezini1@yahoo.com.br - (31) 99229-0038 / (31) 3442-3758", service: "Colaborador", address: "Santo André - Belo Horizonte - MG", latitude: -19.9029982, longitude: -43.9540056, radius: 300, status: "Ativo" },
        { id: 263, name: "Anderson Carlos Lima", type: "F", document: "257.841.098-47", contact: "Anderson Carlos Lima - andersoncarloslima10@gmail.com - (19) 98958-9559", service: "Colaborador", address: "Jardim Santana - Hortolândia - SP", latitude: -22.8717942, longitude: -47.2066083, radius: 300, status: "Ativo" },
        { id: 264, name: "Erlan Castelari Diirr", type: "F", document: "125.767.107-35", contact: "Erlan Castelari Diirr - erlan.castelaridiirr@gmail.com - (28) 99935-3584 / (27) 98133-7163 / (28) 98102-3813", service: "Colaborador", address: "Centro - Rio Novo do Sul - ES", latitude: -20.8644004, longitude: -40.9337386, radius: 300, status: "Ativo" },
        { id: 265, name: "José Romes Pereira da Silva", type: "F", document: "255.582.853-20", contact: "José - joseromes@oi.com.br - (35) 3423-5657 / (35) 99872-5657 / (35) 98411-4511 / José - jromespereira@gmail.com", service: "Colaborador", address: "Foch II - Pouso Alegre - MG", latitude: -22.25053, longitude: -45.9240723, radius: 300, status: "Ativo" },
        { id: 266, name: "Josue Pedro Brollo", type: "F", document: "333.748.642-87", contact: "Josue Pedro Brollo - josuepedrobrollo300@gmail.com - (69) 99245-5659 / (69) 99957-2635", service: "Colaborador", address: "Centro - Novo Progresso  - PA", latitude: -24.6196785, longitude: -53.3220108, radius: 300, status: "Ativo" },
        { id: 267, name: "João Tomé Filho", type: "F", document: "047.051.277-65", contact: "João Tomé - tome_joao@yahoo.com.br - (21) 3845-3935 / (21) 97938-2059", service: "Colaborador", address: "Centro - Duque de Caxias - RJ", latitude: -22.7878522, longitude: -43.3114122, radius: 300, status: "Ativo" },
        { id: 268, name: "Jorge Henrique da Cunha Mourão", type: "F", document: "055.454.472-53", contact: "Jorge Henrique da Cunha Mourão - mouraojorge@hotmail.com - (91) 98122-0674", service: "Colaborador", address: "Castanheira - Belém - PA", latitude: -1.4077631, longitude: -48.4345231, radius: 300, status: "Ativo" },
        { id: 269, name: "José Washington Silva de Albuquerque", type: "F", document: "377.408.223-53", contact: "Washington Albuquerque - washingtonship@hotmail.com - (19) 97404-6106 / (19) 98878-0660", service: "Colaborador", address: "Limeira  - SP", latitude: -22.5615068, longitude: -47.401766, radius: 300, status: "Ativo" },
        { id: 270, name: "Emerson Vandico Halles", type: "F", document: "809.011.829-15", contact: "Emerson Vandico Halles - emerson.seguros@yahoo.com.br;emerson@fenixcuritiba.com.br - (41) 98850-5760 / (11) 97114-6350", service: "Colaborador", address: "Rebouças - Curitiba - PR", latitude: -25.4444772, longitude: -49.2646681, radius: 300, status: "Ativo" },
        { id: 271, name: "L.C.A da Silva Serv. Téc. Seg. e Assessoria Ltda", type: "J", document: "21.133.456/0001-08", contact: "Luiz Carlos - contato@agiseg.com.br - (65) 98150-1706 / 98439-1290", service: "Colaborador", address: "Bosque da Saúde II - Cuiabá - MT", latitude: -15.5899448, longitude: -56.0785086, radius: 300, status: "Ativo" },
        { id: 272, name: "Ricardo Plácido Martins", type: "F", document: "956.118.001-49", contact: "Ricardo - rpmartins10@gmail.com - (61) 99923-8681 / (61) 99246-6386 / (61) 98131-5714 / (61) 3202-0921 / (61) 98445-3471", service: "Colaborador", address: "Taguatinga Norte - Taguatinga - DF", latitude: -15.8030646, longitude: -48.0676008, radius: 300, status: "Ativo" },
        { id: 273, name: "Valdecir de Oliveira Rosa", type: "F", document: "561.871.149-49", contact: "Valdecir - valdeco_oliveira@hotmail.com - (11) 4215-6466 / (11) 94737-5608 / (11) 97032-5705", service: "Colaborador", address: "Jardim das Mamãs - Guarulhos - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 274, name: "Vitor Hugo Correa de Andrade", type: "F", document: "071.898.127-84", contact: "Vitor Hugo - vitorhugocorrea@uol.com.br - (21) 96695-3717", service: "Colaborador", address: "Grama - Paraíba do Sul - RJ", latitude: -22.0738284, longitude: -43.037162, radius: 300, status: "Ativo" },
        { id: 275, name: "Max Miiller da Silva Macedo", type: "J", document: "14.522.702/0001-40", contact: "Max Miiller - max_miillerto@hotmail.com - (63) 99283-0471 / (63) 98409-7624 / (63) 3602-3085", service: "Colaborador", address: "Setor Central - Paraíso do Tocantins - TO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 276, name: "Silvana Ferreira", type: "F", document: "339.345.252-53", contact: "Silvana - silvanaac33@hotmail.com - (68) 2102-4790 / (68) 99971-2705 / (68) 98416-7864", service: "Colaborador", address: "CONJ. UNIVERSITÁRIO - Rio Branco - AC", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 277, name: "Kamilla Dayane da Silva Carrijo", type: "F", document: "", contact: "Kamilla Dayane da Silva Carrijo - megasoscargas@gmail.com - (65) 99978-7703 / (65) 98135-1280", service: "Colaborador", address: "Flor do Cerrado - Nova Mutum - MT", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 278, name: "DUARTE & ESTEVO SERVICOS ADMINISTRATIVOS LTDA", type: "J", document: "20.256.940/0001-53", contact: "LUCIANO APARECIDO ESTEVO - la.estevo@hotmail.com - (11) 95985-0243", service: "Colaborador", address: "Vila Clara - São Paulo - SP", latitude: -22.3334849, longitude: -49.0766773, radius: 300, status: "Ativo" },
        { id: 279, name: "Weverton Muniz Flórido", type: "F", document: "373.871.108-24", contact: "Weverton - wevertonmuniz@yahoo.com.br - (13) 99766-3896 / 3854-3725", service: "Colaborador", address: "bico do pato - Cajati - SP", latitude: -24.7238998, longitude: -48.1009184, radius: 300, status: "Ativo" },
        { id: 280, name: "Erinaldo Costa Dos Santos - ME", type: "J", document: "19.106.689/0001-61", contact: "Erinaldo Costa dos Santos - essurveyor@gmail.com - (92) 99430-7015", service: "Colaborador", address: "Cidade Nova - Manaus - AM", latitude: -3.0299285, longitude: -59.9925943, radius: 300, status: "Ativo" },
        { id: 281, name: "Rafael Martins Teixeira", type: "F", document: "052.942.939-00", contact: "(93) 98407-6217 / (44) 99764-0887 / (44) 99114-3830", service: "Colaborador", address: "Vista Alegre  - Novo Progresso  - PA", latitude: -7.035334, longitude: -55.419158, radius: 300, status: "Ativo" },
        { id: 282, name: "Daniel Luiz Corsato", type: "F", document: "050.560.109-52", contact: "Daniel - danielcorsato@hotmail.com - (43) 98408-7984 / (43) 99690-9754", service: "Colaborador", address: "Centro - Andirá - PR", latitude: -23.0556834, longitude: -50.2269277, radius: 300, status: "Ativo" },
        { id: 283, name: "ALESSANDRO BIASI DE FREITAS", type: "J", document: "24.882.073/0001-12", contact: "Enis Alves Marcal - marcal.operacional@gmail.com - (34) 99270-4020 / (34) 99958-0121 / (34) 99270-4020 / Alessandro Biasi - biasi2012@icloud.com - (34) 99342-5061 / Corporativo - abmsconsultorias.comissarios@gmail.com - (34) 99813-3451", service: "Colaborador", address: "Zona Rural  - Uberlândia - MG", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 284, name: "Silvio Luiz Ribeiro", type: "F", document: "698.882.724-20", contact: "Silvio - silvionagratho@hotmail.com - (81) 99528-7019", service: "Colaborador", address: "Cajueiro Seco - Jaboatão dos Guararapes - PE", latitude: -8.1708244, longitude: -34.9302827, radius: 300, status: "Ativo" },
        { id: 285, name: "Francisco Edson de Paula Azevedo", type: "F", document: "143.728.783-20", contact: "Edson Azevedo - edsondepaulaazevedo@gmail.com - (85) 98653-6170 / (85) 99720-9257", service: "Colaborador", address: "Cidade dos Funcionários - Fortaleza - CE", latitude: -3.7947477, longitude: -38.4981434, radius: 300, status: "Ativo" },
        { id: 286, name: "Sergio Vilar Monteiro", type: "F", document: "199.379.828-55", contact: "Sergio - sergiovilar1974@gmail.com - (13) 99137-5399", service: "Colaborador", address: "Vila Belmiro - Santos - SP", latitude: -23.9513973, longitude: -46.3374426, radius: 300, status: "Ativo" },
        { id: 287, name: "José Carlos Zagui", type: "F", document: "490.492.759-15", contact: "José Carlos Zagui - jcregulacoes@gmail.com;jose301062@gmai.com - (66) 98110-4444", service: "Colaborador", address: "Centro - Primavera do Leste - MT", latitude: -15.5646584, longitude: -54.3263738, radius: 300, status: "Ativo" },
        { id: 288, name: "Raul Soares Cruz", type: "F", document: "017.647.115-48", contact: "Raul  - raulbahiabrasil@gmail.com - (71) 99300-5921 / (71) 99712-9723", service: "Colaborador", address: "Pituaçu - Salvador - BA", latitude: -12.9651749, longitude: -38.4143371, radius: 300, status: "Ativo" },
        { id: 289, name: "Adauto Vinicius Prescinotti Rolim", type: "J", document: "03.228.067/0001-76", contact: "Adauto - roller.seguros@gmail.com - (35) 98429-9781 / (35) 99163-0094", service: "Colaborador", address: "jardim alvorada - Alfenas - MG", latitude: -21.4217407, longitude: -45.9692431, radius: 300, status: "Ativo" },
        { id: 290, name: "Evandro Dias Brandão", type: "J", document: "32.164.609/0001-92", contact: "Evandro - evandro.brandao@hotmail.com - (77) 99963-7818 / (77) 98858-3217", service: "Colaborador", address: "Vila Elisa  - Vitoria a Conquista - BA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 291, name: "Jonathan Carlos da Paixão Martins", type: "F", document: "051.477.624-26", contact: "Jonathan - joncpmartins@gmail.com - (81) 98875-1293", service: "Colaborador", address: "Curado II - Jaboatão dos Guararapes - PE", latitude: -8.0806958, longitude: -34.9984755, radius: 300, status: "Ativo" },
        { id: 292, name: "Rafael da Silva Santos", type: "F", document: "020.873.975-03", contact: "Rafael Silva Santos - rafael.ssantos85@gmail.com - (75) 99976-9047 / (75) 99142-0469", service: "Colaborador", address: "Feira de Santana  - BA", latitude: -12.2578934, longitude: -38.9598047, radius: 300, status: "Ativo" },
        { id: 293, name: "Robson Roberto Girola", type: "F", document: "018.763.659-19", contact: "Robsoin - robson@girola.com.br;robsongirola@bol.com.br - (44) 99133-1949 / (44) 99737-3266", service: "Colaborador", address: "Centro - Campo Mourão - PR", latitude: -24.0457889, longitude: -52.3837365, radius: 300, status: "Ativo" },
        { id: 294, name: "JF Franssão", type: "J", document: "30.173.159/0001-79", contact: "Alcino - josianefranssao@gmail.com;inacio.jsc@gmail.com - (44) 99906-1160 / (44) 99993-3408", service: "Colaborador", address: "Jardim Universo - Maringá - PR", latitude: -23.457307, longitude: -51.9425058, radius: 300, status: "Ativo" },
        { id: 295, name: "Ulisses Alves dos Santos Junior", type: "F", document: "264.533.288-95", contact: "Ulisses - ulisses.vistoria@gmail.com - (11) 94306-8921 / (11) 93939-0132", service: "Colaborador", address: "São Paulo  - São Bernado do Campo - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 296, name: "Vanderley Monteiro de Barros", type: "F", document: "045.912.699-73", contact: "Vanderley - vanderleybarros@hotmail.com - (44) 3037-2343 / (44) 99845-3848 / (44) 99135-1302", service: "Colaborador", address: "Parque Residencial Bom Pastor - Sarandi - PR", latitude: -23.4338515, longitude: -51.856363, radius: 300, status: "Ativo" },
        { id: 297, name: "Wanderson Hilário de Souza", type: "F", document: "794.415.051-53", contact: "Wanderson - wanderson@frankcomissaria.com - (62) 3945-6908 / (62) 98201-2223 / (62) 99906-6410", service: "Colaborador", address: "Residencial Primavera - Goiânia - GO", latitude: -16.5871954, longitude: -49.3824867, radius: 300, status: "Ativo" },
        { id: 298, name: "Felype de Souza Teixeira", type: "F", document: "074.013.931-23", contact: "Felype - felype@frankcomissaria.com - (62) 3945-6908 / (62) 99690-3221", service: "Colaborador", address: "Setor Nova Suiça - Goiânia - GO", latitude: -16.712736, longitude: -49.2612495, radius: 300, status: "Ativo" },
        { id: 299, name: "Neuclezio Rodrigues Vieira", type: "F", document: "996.964.281-20", contact: "Neuclezio Rodrigues Vieira - neuclezio@hotmail.com - (62) 99263-1161 / (62) 99611-6262", service: "Colaborador", address: "Centro - Ribeirão Cascalheira - MT", latitude: -12.4853546, longitude: -51.5225449, radius: 300, status: "Ativo" },
        { id: 300, name: "Welvis Souza Ferreira", type: "F", document: "933.557.502-04", contact: "Welvis Souza Ferreira  - welvis@frankcomissaria.com - (62) 3945-6908 / (62) 98201-1942", service: "Colaborador", address: "Setor Nova Suiça - Goiânia - GO", latitude: -16.712736, longitude: -49.2612495, radius: 300, status: "Ativo" },
        { id: 301, name: "Luciano Martins da Rocha", type: "F", document: "018.683.239-78", contact: "Luciano M Rocha  - rochappi@gmail.com - (44) 98815-0500 / Luciano Rocha  - lucianoprocha@hotmail.com  - (12) 99600-5824 / (12) 98225-8941", service: "Colaborador", address: "Zona I - Umuarama - PR", latitude: -23.7604389, longitude: -53.3220227, radius: 300, status: "Ativo" },
        { id: 302, name: "Thiago Humberto Naves Magalhães", type: "F", document: "014.450.746-30", contact: "Thiago Humberto - thiagohumberto3@gmail.com - (34) 99641-4482 / (34) 99179-9706 / (34) 3231-5554", service: "Colaborador", address: "JD. Patricia  - Uberlandia  - MG", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 303, name: "Albéricle Cabral Nunes", type: "F", document: "966.210.601-49", contact: "Albéricle Cabral  - albericle.vistoriador@hotmail.com  - (66) 99912-8556", service: "Colaborador", address: "Centro - Jaciara - MT", latitude: -15.9651303, longitude: -54.9679182, radius: 300, status: "Ativo" },
        { id: 304, name: "Paulo Batista de Lima", type: "F", document: "275.421.458-51", contact: "Paulo B Lima  - blpaulo@hotmail.com;paulo@fenixcuritiba.com.br - (41) 99229-5689", service: "Colaborador", address: "Rebouças - Curitiba - PR", latitude: -25.4444772, longitude: -49.2646681, radius: 300, status: "Ativo" },
        { id: 305, name: "Antônio Carlos Santos", type: "F", document: "479.533.909-06", contact: "Antônio Carlos Santos - toninho.sinistros@hotmail.com;toninho@fenixcuritiba.com.br - (41) 99600-9525", service: "Colaborador", address: "Rebouças - Curitiba - PR", latitude: -25.4444772, longitude: -49.2646681, radius: 300, status: "Ativo" },
        { id: 306, name: "Jose Carlos de Freitas", type: "F", document: "404.509.459-87", contact: "Jose C. Freitas  - josecarlosregulador@hotmail.com - (41) 99782-5732", service: "Colaborador", address: "Rebouças - Curitiba - PR", latitude: -25.4444772, longitude: -49.2646681, radius: 300, status: "Ativo" },
        { id: 307, name: "Luiz Alexandre Nunes", type: "F", document: "182.253.579-49", contact: "Luiz A Nunes  - luiznunesperito@hotmail.com - (41) 99991-1604 / (41) 99844-4541", service: "Colaborador", address: "Rebouças - Curitiba - PR", latitude: -25.4444772, longitude: -49.2646681, radius: 300, status: "Ativo" },
        { id: 308, name: "Júlio André Vaz", type: "F", document: "061.641.859-04", contact: "Júlio A. Vaz  - julioandrevaz@hotmail.com - (41) 99940-6986", service: "Colaborador", address: "Rebouças - Curitiba - PR", latitude: -25.4444772, longitude: -49.2646681, radius: 300, status: "Ativo" },
        { id: 309, name: "Paulo Sergio Ventura", type: "F", document: "856.621.789-68", contact: "Paulo S Ventura  - paulo.psvresgate@hotmail.com - (41) 99500-3024 / (41) 98710-8613", service: "Colaborador", address: "Rebouças - Curitiba - PR", latitude: -25.4444772, longitude: -49.2646681, radius: 300, status: "Ativo" },
        { id: 310, name: "Almir Rodrigues", type: "F", document: "582.518.399-04", contact: "Almir Rodrigues  - alm.rodrigues@hotmail.com - (41) 99187-0185", service: "Colaborador", address: "Rebouças - Curitiba - PR", latitude: -25.4444772, longitude: -49.2646681, radius: 300, status: "Ativo" },
        { id: 311, name: "Marta Silva Crestani", type: "F", document: "037.206.729-80", contact: "Marta S. Crestani - paulocrestanicajati@gmail.com - (13) 99778-8363 / (13) 98230-0735", service: "Colaborador", address: "Rebouças - Curitiba - PR", latitude: -25.4444772, longitude: -49.2646681, radius: 300, status: "Ativo" },
        { id: 312, name: "Francisco de Assis M. Junior", type: "F", document: "105.282.447-10", contact: "Francisco de Assis M. Junior  - filial.vitoria@icloud.com;es.serra@yahoo.com.br - (27) 30672694 / (27) 999141404", service: "Colaborador", address: "José de Anchieta - Serra - ES", latitude: -20.1953089, longitude: -40.2746322, radius: 300, status: "Ativo" },
        { id: 313, name: "Luciana Marcelino Monteiro", type: "F", document: "114.139.077-92", contact: "Luciana Marcelino Monteiro - filial.vitoria@icloud.com;es.serra@yahoo.com.br - (27) 35337915 / (27) 30672694 / (27) 993129661", service: "Colaborador", address: "José de Anchieta - Serra - ES", latitude: -20.1953089, longitude: -40.2746322, radius: 300, status: "Ativo" },
        { id: 314, name: "Andiel Ramos Vermeile", type: "F", document: "306.643.748-59", contact: "Andiel Ramos Vermeile - vermeileandiel@gmail.com - (11) 976748320", service: "Colaborador", address: "Vila Nova Bonsucesso - Guarulhos - SP", latitude: -23.407479, longitude: -46.3905246, radius: 300, status: "Ativo" },
        { id: 315, name: "Carlos Henrique Rossi Lima", type: "F", document: "369.550.848-52", contact: "", service: "Colaborador", address: "Jardim Primeiro de Maio - Sertãozinho - SP", latitude: -21.1218853, longitude: -47.9983606, radius: 300, status: "Ativo" },
        { id: 316, name: "Marcelo Silva", type: "F", document: "004.373.911-32", contact: "Marcelo Silva - marceloveiioroo@gmail.com;angeloregulador@globo.com;acsoreguladora@globo.com - (66) 99967-8486", service: "Colaborador", address: "Hélio Ponce de Arruda - Várzea Grande - MT", latitude: -15.6516587, longitude: -56.0946869, radius: 300, status: "Ativo" },
        { id: 317, name: "Nilson Lourenço", type: "F", document: "016.850.471-57", contact: "Nilson - nilsontnn2011@live.com - (66) 99602-3897", service: "Colaborador", address: "Terra Nova  - MT", latitude: -15.5809469, longitude: -56.0694173, radius: 300, status: "Ativo" },
        { id: 318, name: "Jorge Custodio Guimarães de Araujo", type: "F", document: "059.649.656-79", contact: "Jorge Custodio  - madeirasvendanova@gmail.com - (31) 99943-4429 / (31) 98910-0451", service: "Colaborador", address: "Frimisa - Santa Luzia - MG", latitude: -19.7584673, longitude: -43.88244, radius: 300, status: "Ativo" },
        { id: 319, name: "João Fernando Delacosta Munhoz", type: "F", document: "314.501.208-81", contact: "Fernando  - fernando.delacosta83@gmail.com - (19) 97158-7658", service: "Colaborador", address: "Parque Residencial Sabias - Indaiatuba  - SP", latitude: -23.1168284, longitude: -47.2632906, radius: 300, status: "Ativo" },
        { id: 320, name: "Ronan Rodrigues de Freitas", type: "F", document: "047.556.497-90", contact: "Ronan Rodrigues - ronanfreitas75@yahoo.com - (32) 98855-7073", service: "Colaborador", address: "Centro  - Muriae - MG", latitude: -21.132418, longitude: -42.358276, radius: 300, status: "Ativo" },
        { id: 321, name: "Amilton Batista Borges", type: "F", document: "831.212.931-68", contact: "Amilton Batista Borges - amilton_borges@hotmail.com - (63) 992577775 / (63) 999768000", service: "Colaborador", address: "Dom Orione - Araguaína - TO", latitude: -7.192882, longitude: -48.2142135, radius: 300, status: "Ativo" },
        { id: 322, name: "Bruno Alves Muller", type: "F", document: "048.304.196-36", contact: "Bruno Alves Muller - brunoadmlb@gmail.com - (32) 99981-5789 / (32) 98816-0799", service: "Colaborador", address: "Granbery - Juiz de Fora - MG", latitude: -21.7675479, longitude: -43.3437945, radius: 300, status: "Ativo" },
        { id: 323, name: "Rogério Roaldo Carvalho de Jesus", type: "F", document: "716.545.421-72", contact: "Rogério Roaldo Carvalho de Jesus - rogerioroaldo@gmail.com - (65) 99658-1448 / (66) 98411-3109 / (65) 99942-5479", service: "Colaborador", address: "Boganville - Sinop - MT", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 324, name: "Paulo Donizete de Oliveira Brandalise", type: "F", document: "001.215.971-99", contact: "Paulo Donizete de Oliveira Brandalise - paulobrandalise.grt@gmail.com - (66) 35524195 / (66) 999798823 / (66) 999284111 / (66) 992226409 / (66) 996758131 / (66) 992007799", service: "Colaborador", address: "Jardim Vitoria - Guarantã do Norte - MT", latitude: -9.9523163, longitude: -54.8912103, radius: 300, status: "Ativo" },
        { id: 325, name: "Sérgio das Candeias", type: "F", document: "551.839.051-34", contact: "Sérgio das Candeias - sergio.vdi@hotmail.com - (66) 999730690 / (66) 997100631 / (65) 999061163", service: "Colaborador", address: "Novo Horizonte - Alto Garças - MT", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 326, name: "Cristiano Vieira da Silva", type: "F", document: "925.460.801-72", contact: "Cristiano Vieira da Silva - vieirasilva2017@hotmail.com - (65) 992520815 / (65) 999154754", service: "Colaborador", address: "Distrito Industrial - Cuiabá - MT", latitude: -15.6784308, longitude: -55.9576463, radius: 300, status: "Ativo" },
        { id: 327, name: "Almir Romano Fonseca Junior", type: "F", document: "732.187.231-91", contact: "Almir Romano Fonseca Junior - almirromano1987@gmail.com - (66) 999497911 / (66) 993637661 / (66) 981257502 / (66) 981353204", service: "Colaborador", address: "Zona Rural - Campo Verde - MT", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 328, name: "Ozieu Rodrigues da Silva", type: "F", document: "038.615.431-76", contact: "Ozieu Rodrigues da Silva - oziel.cmreguladora@gmail.com - (63) 999666745 / (63) 992437544 / (63) 998111229 / (63) 984285148 / (63) 992908722", service: "Colaborador", address: "Vila Goiás - Araguaína - TO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 329, name: "Carlito Vieira Cardoso", type: "F", document: "449.272.663-20", contact: "Carlito Vieira Cardoso - carlito.cmreguladora@gmail.com - (63) 99966-6745 / (63) 98111-1229 / (63) 99241-0220", service: "Colaborador", address: "Catumbi - Balsas  - MA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 330, name: "Diego Soares Ferreira", type: "F", document: "951.931.972-72", contact: "Diego Soares Ferreira - diego.cmreguladora@gmail.com - (63) 999666745 / (63) 992410220 / (63) 981111229 / (63) 984605041 / (63) 992896991", service: "Colaborador", address: "Santa Helena - Araguaína - TO", latitude: -7.2073309, longitude: -48.2078839, radius: 300, status: "Ativo" },
        { id: 331, name: "André Carlos Rodrigues da Silva", type: "F", document: "034.073.311-00", contact: "André Carlos Rodrigues da Silva - andre.cmreguladora@gmail.com - (63) 99966-6745 / (63) 98111-1229 / (63) 99241-0220", service: "Colaborador", address: "Vila Goiás - Araguaína - TO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 332, name: "Márcio Steiglader Ojeda", type: "F", document: "908.247.170-15", contact: "Márcio Steiglader Ojeda - marcio.ojeda37@gmail.com;marcio.comissariodeavarias@gmail.com - (51) 981019264", service: "Colaborador", address: "Jardim Leopoldina - Porto Alegre - RS", latitude: -30.0185729, longitude: -51.1136484, radius: 300, status: "Ativo" },
        { id: 333, name: "Thiago Salustiano", type: "F", document: "299.916.458-02", contact: "Thiago Salustiano - salustiano.thiago@gmail.com - (14) 991726034 / (11) 39836411", service: "Colaborador", address: "Jardim Vista Alegre - São Paulo - SP", latitude: -22.5810872, longitude: -47.3745947, radius: 300, status: "Ativo" },
        { id: 334, name: "André Luiz Lemes", type: "F", document: "276.832.318-78", contact: "André Luiz Lemes - aluizlemes@gmail.com; andre.llemescomissariadeavarias@outlook.com - (16) 99634-2628", service: "Colaborador", address: "Jardim Zara - Ribeirão Preto - SP", latitude: -21.1786752, longitude: -47.7675923, radius: 300, status: "Ativo" },
        { id: 335, name: "Ivan Luis Santos dos Anjos", type: "F", document: "802.158.585-49", contact: "Ivan Luis Santos dos Anjos - cargasfsa@hotmail.com - (84) 987518023 / (84) 982598900", service: "Colaborador", address: "Lagoa Salgada - Feira de Santana - BA", latitude: -12.1696859, longitude: -38.9367713, radius: 300, status: "Ativo" },
        { id: 336, name: "Gabriel Walter Mauss dos Santos", type: "F", document: "050.359.500-42", contact: "Gabriel Walter Mauss dos Santos - gabriel@expertisereguladora.com;plantão@expertisereguladora.com; administrativo@expertisereguladora.com - (51) 995902002 / (51) 996416756 / (51) 98020-6700", service: "Colaborador", address: "Picada Verão - Sapiranga - RS", latitude: -29.570249, longitude: -51.0337478, radius: 300, status: "Ativo" },
        { id: 337, name: "Vithor Rosales Borges", type: "F", document: "034.468.390-70", contact: "Vithor Rosales Borges - vithorrosales@hotmail.com - (51) 998921506", service: "Colaborador", address: "Bom Fim - Porto Alegre - RS", latitude: -30.0333968, longitude: -51.2117199, radius: 300, status: "Ativo" },
        { id: 338, name: "Elias Laureano Pires", type: "F", document: "010.625.076-06", contact: "Elias - eliasfuneraria@gmail.com - (33) 98447-0077 / (33) 98459-8006", service: "Colaborador", address: "Vila Nova  - Manhuaçu - MG", latitude: -20.225016, longitude: -42.1622551, radius: 300, status: "Ativo" },
        { id: 339, name: "Valdeli Ferreira dos Santos", type: "F", document: "604.370.141-34", contact: "Valdeli  - encomendas.ferreira@hotmail.com - (66) 99621-3966 / (65) 98422-8061", service: "Colaborador", address: "Residencial Vitória Régia - SINOP - MT", latitude: -12.535767, longitude: -55.7369676, radius: 300, status: "Ativo" },
        { id: 340, name: "Diogo Nunes Mendes", type: "F", document: "810.905.870-15", contact: "Diogo Nunes Mendes - vistoria@volarereguladora.com.br - (51) 989272014", service: "Colaborador", address: "Viamópolis - Viamão - RS", latitude: -30.0833033, longitude: -51.0850137, radius: 300, status: "Ativo" },
        { id: 341, name: "Gabriel Pereira da Silva", type: "F", document: "871.307.000-25", contact: "Gabriel Pereira da Silva - vistoria@volarereguladora.com.br - (51) 999865837", service: "Colaborador", address: "Vila Conceição - Porto Alegre - RS", latitude: -30.1205656, longitude: -51.2570951, radius: 300, status: "Ativo" },
        { id: 342, name: "Rodrigo Ribeiro Pinheiro", type: "F", document: "029.257.649-83", contact: "Rodrigo Ribeiro Pinheiro - pvistorias@icloud.com - (43) 988399099", service: "Colaborador", address: "Jardim Império do Sol - Londrina - PR", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 343, name: "Rafael de Almeida", type: "F", document: "060.458.449-04", contact: "Rafael de Almeida  - rafael.sinistros.87@gmail.com - (41) 998637161", service: "Colaborador", address: "Uberaba - Curitiba - PR", latitude: -25.4849252, longitude: -49.2153133, radius: 300, status: "Ativo" },
        { id: 344, name: "Heder Shildran Bitencourt", type: "F", document: "034.076.529-17", contact: "Heder Shildran Bitencourt - heder_preta@hotmail.com - (45) 999684553", service: "Colaborador", address: "Cascavel - PR", latitude: -24.9554996, longitude: -53.4560544, radius: 300, status: "Ativo" },
        { id: 345, name: "Daiane Georgea de Oliveira dos Santos", type: "F", document: "078.919.889-43", contact: "Daiane Georgia de Oliveira dos Santos - giorgiadaiane@gmail.com - (45) 99133-6941", service: "Colaborador", address: "Francisco Beltão  - PR", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 346, name: "Marcos Antonio Guedes de Albuquerque", type: "F", document: "009.165.710-50", contact: "Marcos Antonio Guedes de Albuquerque - mabuquerque@hotmail.com; ma27buquerque@gmail.com; mg29buquerque@gmail.com; anaregostm@gmail.com; marcosorto@ibest.com.br - (93) 992241460 / (63) 981314002 / (93) 981204157 / (63) 992900215 / (54) 991791253 / (54) 991005931 / (63) 991043621", service: "Colaborador", address: "Prainha - Santarém - PA", latitude: -2.8898948, longitude: -55.6774235, radius: 300, status: "Ativo" },
        { id: 347, name: "Altemar José de Rosa Milani", type: "F", document: "932.839.469-49", contact: "Altemar José de Rosa Milani - altemarmilani@bol.com.br; elizandra-fatima@hotmail.com - (45) 991562605", service: "Colaborador", address: "Centro - Santa Izabel do Oeste - PR", latitude: -15.6521401, longitude: -56.1732215, radius: 300, status: "Ativo" },
        { id: 348, name: "Edson Philyppe Alves Gonçalves", type: "F", document: "045.710.489-98", contact: "Edson Philyppe Alves Gonçalves - edsonphilyppe@gmail.com - (48) 98808-5852", service: "Colaborador", address: "Praia de Fora/Pontal - Palhoça - SC", latitude: -27.7275837, longitude: -48.6392459, radius: 300, status: "Ativo" },
        { id: 349, name: "Mateus de Souza", type: "F", document: "134.392.706-45", contact: "Mateus de Souza - mateussouzaa233@gmail.com - (31) 99666-2317 / (31) 98869-7385", service: "Colaborador", address: "São Luiz - Betim - MG", latitude: -19.932118, longitude: -44.1278201, radius: 300, status: "Ativo" },
        { id: 350, name: "SERRA TESTE", type: "F", document: "401.238.408-21", contact: "SERRA TESTE - franca@serraecompany.com.br - (11) 98578-2569", service: "Colaborador", address: "", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 351, name: "Marco Túlio Ferreira", type: "F", document: "999.276.916-53", contact: "Marco Túlio Ferreira - mtuliof@yahoo.com.br - (34) 99210-8693 / (34) 99954-6646", service: "Colaborador", address: "Presidente Roosevelt - Uberlândia - MG", latitude: -18.8970779, longitude: -48.2841981, radius: 300, status: "Ativo" },
        { id: 352, name: "Filipe Eduardo de Souza", type: "F", document: "102.762.716-10", contact: "Felipe  - filipeeduardosouza@hotmail.com - (31) 98656-8653", service: "Colaborador", address: "Iguaçu  - Ipatinga - MG", latitude: -19.4760346, longitude: -42.5495463, radius: 300, status: "Ativo" },
        { id: 353, name: "Valter de Freitas Garcia", type: "F", document: "402.521.188-20", contact: "Valter de Freitas Garcia - valterfg2017@gmail.com - (17) 99767-0326 / (17) 996090982", service: "Colaborador", address: "São Lourenço 3 - Ouroeste - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 354, name: "Luciano Ribeiro Visinha", type: "F", document: "548.126.826-49", contact: "Luciano Vizinha - sgt.lucianoribeiro@gmail.com - (34) 99111-1369 / (34) 98815-8153 / (34) 99342-5061", service: "Colaborador", address: "Leblon - Uberaba - MG", latitude: -19.7676509, longitude: -47.9291741, radius: 300, status: "Ativo" },
        { id: 355, name: "Thomaz Rodrigues de Souza", type: "F", document: "086.154.766-75", contact: "Thomaz Rodrigues de Souza - thomaz_rodrigues01@hotmail.com; biasi2012@gmail.com - (34) 99121-2310 / (34) 99342-5061", service: "Colaborador", address: "Bem Viver - Uberlândia - MG", latitude: -18.9298695, longitude: -48.2115779, radius: 300, status: "Ativo" },
        { id: 356, name: "Luiz Antonio Mazuco Junior", type: "F", document: "213.032.788-55", contact: "Luiz Antonio Mazuco Junior - juniormazuco@hotmail.com - (17) 99709-6447 / (17) 99657-9573", service: "Colaborador", address: "Bela Vista - Santa Fé do Sul - SP", latitude: -20.2017826, longitude: -50.9210009, radius: 300, status: "Ativo" },
        { id: 357, name: "Lucilene Aparecida da Costa Palomares", type: "J", document: "35.179.731/0001-20", contact: "Luiz Roberto Palomares - luizpalomares@gmail.com - (65) 99943-3793 / (65) 99242-9501", service: "Colaborador", address: "Jardim Gramado - Cuiabá - MT", latitude: -15.6390365, longitude: -56.056235, radius: 300, status: "Ativo" },
        { id: 358, name: "Freizer da Silva Ávila", type: "F", document: "522.227.211-72", contact: "Freizer da Silva Ávila - freizerxavila@gmail.com - (65) 99962-9297", service: "Colaborador", address: "CPA IV - Cuiabá - MT", latitude: -15.5575329, longitude: -56.0310979, radius: 300, status: "Ativo" },
        { id: 359, name: "Eduardo Osvino de Souza schleichera", type: "F", document: "032.201.281-30", contact: "Eduardo Osvino de Souza schleichera - eduardo.financeiro@formula1pneus.com.br; eduardo_schleicher@hotmail.com - (93) 3502-2019 / (93) 3502-2797 / (93) 3502-2939 / (93) 3502-2521 / (66) 99910-2489", service: "Colaborador", address: "Altamira - Castelo dos Sonhos - PA", latitude: -8.3136857, longitude: -55.0937134, radius: 300, status: "Ativo" },
        { id: 360, name: "Sérgio Rocha Gomes", type: "F", document: "452.165.921-72", contact: "Sérgio Rocha Gomes - sergioperito@terra.com.br - (66) 99669-0999", service: "Colaborador", address: "Zona Rural - Rondonópolis  - MT", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 361, name: "Thais Cristina Felício", type: "F", document: "089.563.338-82", contact: "Thais  - thais.felicioo@hotmail.com - (11) 2249-1151 / (11) 96466-6068", service: "Colaborador", address: "Parque Edu Chaves - São Paulo - SP", latitude: -23.475745, longitude: -46.5668027, radius: 300, status: "Ativo" },
        { id: 362, name: "João Fernando Marques Pereira", type: "F", document: "248.349.228-20", contact: "João Fernando - vitoriaregia.reguladora@gmail.com - (31) 99870-6397", service: "Colaborador", address: "Serra Verde (Venda Nova) - Belo Horizonte - MG", latitude: -19.7927477, longitude: -43.9561941, radius: 300, status: "Ativo" },
        { id: 363, name: "Edmar Correa da Costa", type: "F", document: "024.497.181-17", contact: "Edmar Correa da Costa - edmarcosta2020@outlook.com - (65) 99946-9843 / (65) 99318-5863", service: "Colaborador", address: "São Francisco - Comodoro - MT", latitude: -14.8636102, longitude: -59.6532057, radius: 300, status: "Ativo" },
        { id: 364, name: "Luiz Carlos de Oliveira", type: "F", document: "360.538.216-91", contact: "Luiz Carlos de Oliveira - luizcarlosabia46@yahoo.com.br - (34) 3222-2929 / (34) 99136-3058 / (34) 99342-5061", service: "Colaborador", address: "Martins - Uberlândia - MG", latitude: -18.9095759, longitude: -48.2817182, radius: 300, status: "Ativo" },
        { id: 365, name: "Ana Laura Pereira Gonçalves", type: "F", document: "134.602.756-00", contact: "Ana Laura Pereira Gonçalves  - analaurapgoncalves@hotmail.com - (64) 98407-6972 / (64) 98407-6972", service: "Colaborador", address: "Santa Maria - Monte Alegre de Minas - MG", latitude: -18.8669922, longitude: -48.8699113, radius: 300, status: "Ativo" },
        { id: 366, name: "Maxwel Bruno Santos Costa", type: "F", document: "019.858.022-36", contact: "Maxwel Bruno Santos Costa - brunomaxwel66@gmail.com - (93) 9911-2934", service: "Colaborador", address: "Gama - DF", latitude: -16.0170857, longitude: -48.0653054, radius: 300, status: "Ativo" },
        { id: 367, name: "CAB dos Santos - ME", type: "J", document: "23.926.951/0001-91", contact: "Cezar Augusto - mnc.ambiental@hotmail.com - (69) 99965-8045 / Cezar Augusto - (69) 992516455", service: "Colaborador", address: "Bairro Cidade Verde I - Vilhena - RO", latitude: -12.7130022, longitude: -60.1334117, radius: 300, status: "Ativo" },
        { id: 368, name: "Paulo Sérgio da Silva", type: "F", document: "132.685.648-01", contact: "Paulo Sérgio da Silva - paulopastor281@gmail.com - (11) 97190-2563 / (11) 94793-0409", service: "Colaborador", address: "Vila Taquari - São Paulo - SP", latitude: -23.9872178, longitude: -48.8991006, radius: 300, status: "Ativo" },
        { id: 369, name: "Edmilson de Santana (preposto Cezar Augusto/Vilhena)", type: "F", document: "526.853.909-44", contact: "Edmilson de Santana - mnc.ambiental@hotmail.com - (69) 99235-8568", service: "Colaborador", address: "Centro - Ji-Paraná - RO", latitude: -10.8779287, longitude: -61.9505187, radius: 300, status: "Ativo" },
        { id: 370, name: "Mauro Celso Milani (preposto Cezar Augusto)", type: "F", document: "480.847.949-49", contact: "Mario Celso Milani - mnc.ambiental@hotmail.com - (69) 993492765", service: "Colaborador", address: "Centro - Campo Novo do Parecis - MT", latitude: -13.6559155, longitude: -57.8870604, radius: 300, status: "Ativo" },
        { id: 371, name: "Alex Barbasa de Santana", type: "F", document: "006.179.231-40", contact: "Alex  - alexsantanaprestador@outlook.com - (63) 99221-8521", service: "Colaborador", address: "Loteamento Araguaína Sul - Araguaína - TO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 372, name: "Fabio Alan Caires", type: "F", document: "221.795.588-80", contact: "Fábio Alan Caires - fabioacaires@gmail.com - (19) 99766-3065", service: "Colaborador", address: "Higienópolis - Piracicaba - SP", latitude: -22.7394565, longitude: -47.6440345, radius: 300, status: "Ativo" },
        { id: 373, name: "Ane Pamela Belem dos Santos", type: "F", document: "769.842.062-00", contact: "Ane Pamela Belem dos Santos - ane.atual@gmail.com - (69) 99278-6810 / (69) 3301-7963 / (69) 99245-2544", service: "Colaborador", address: "Esperança da Comunidade - Porto Velho - RO", latitude: -8.7463884, longitude: -63.8446507, radius: 300, status: "Ativo" },
        { id: 374, name: "Rafael Victor Belem dos Santos", type: "F", document: "006.294.122-43", contact: "Rafael Victor Belem dos Santos - rafaelvistoriador@bol.com.br - (69) 99269-2021 / (69) 3301-7963 / (69) 99245-2544", service: "Colaborador", address: "Rio Madeira - Porto Velho - RO", latitude: -8.7358293, longitude: -63.8722077, radius: 300, status: "Ativo" },
        { id: 375, name: "Nielson Luciano da Silva", type: "F", document: "053.562.931-19", contact: "Nielson - nielson.cmreguladora@gmail.com - (63) 99966-6745 / (63) 99241-0220 / (63) 98111-1229", service: "Colaborador", address: "Setor Central - Paraíso do Tocantins - TO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 376, name: "José Ricardo Ferreira", type: "F", document: "012.238.687-61", contact: "José Ricardo Ferreira - ricferreira62@gmail.com; gustavo_soaresrj@globo.com - (21) 964499259", service: "Colaborador", address: "Barra da Tijuca - Rio de Janeiro - RJ", latitude: -22.9997404, longitude: -43.3659929, radius: 300, status: "Ativo" },
        { id: 377, name: "Henrique Fernandes Cardoso", type: "F", document: "091.685.977-03", contact: "Henrique Fernandes Cardoso - henriquealtovalor@hotmail.com; gustavo_soaresrj@globo.com - (21) 97044-9909", service: "Colaborador", address: "Barra da Tijuca - Rio de Janeiro - RJ", latitude: -22.9997404, longitude: -43.3659929, radius: 300, status: "Ativo" },
        { id: 378, name: "Edivaldo Henrique da Silva", type: "J", document: "36.766.412/0001-84", contact: "Edivaldo Henrique da Silva - edivaldo_ehdas@hotmail.com - (19) 99905-4492 / (19) 3308-1435", service: "Colaborador", address: "Jardim Conceição (Sousas) - Campinas - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 379, name: "Regina Campos Mormul", type: "J", document: "27.204.562/0001-03", contact: "Rogério Carlos Mocelin - rcmocelin@hotmail.com - (65) 99985-0678 / (66) 99209-0984 / (65) 99999-2210 / (66) 99224-3938", service: "Colaborador", address: "Nova Barra Norte - Barra Graças - MT", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 380, name: "Danillo Gomes Carneiro", type: "F", document: "019.144.511-80", contact: "Danillo Gomes Carneiro - danillogomespirata@gmail.com - (66) 99619-9677 / (66) 99227-4313 / (65) 99999-2210 / (66) 99224-3938", service: "Colaborador", address: "Domingos Mariano - Barra dos Garças - MT", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 381, name: "José Rodrigo Gonçalves", type: "F", document: "187.738.538-79", contact: "José Rodrigo Gonçalves - rodivistorias@gmail.com - (11) 97596-9594 / (11) 99969-3897", service: "Colaborador", address: "Jardim São Miguel - Bragança Paulista - SP", latitude: -22.9461109, longitude: -46.5625454, radius: 300, status: "Ativo" },
        { id: 382, name: "Moises Teles Costa de Jesus", type: "F", document: "060.859.165-31", contact: "Moises Teles Costa de Jesus - arquitetura.moi@hotmail.com - (73) 99841-9635 / (73) 988989514", service: "Colaborador", address: "Santo António - Itabuna - BA", latitude: -14.7456775, longitude: -39.3291879, radius: 300, status: "Ativo" },
        { id: 383, name: "Juvenil Alves da Guia", type: "F", document: "803.704.201-44", contact: "Juvenil Alves da Guia - juvenilalves.guia@gmail.com - (65) 99279-4755 / (65) 99925-5700 / (65) 99927-8888", service: "Colaborador", address: "Cohab Marzagão - Nobres  - MT", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 384, name: "Wesley Junio Alvarenga", type: "F", document: "048.950.506-61", contact: "Wesley Junio Alvarenga - wjreguladora@hotmail.com - (35) 98401-1668 / Corporativo - reguladoravga@hotmail.com / Wesley - wesleyalvarenga14@gmail.com", service: "Colaborador", address: "Vila Murad - Varginha - MG", latitude: -21.5580257, longitude: -45.450029, radius: 300, status: "Ativo" },
        { id: 385, name: "Gilson Carvalho Tito", type: "F", document: "001.572.045-45", contact: "Gilson Carvalho Tito - gilsontito9@gmail.com - (75) 99208-0440 / (75) 99916-4063 / (75) 99249-0158", service: "Colaborador", address: "Santa Mônica - Feira de Santana - BA", latitude: -12.2615379, longitude: -38.9385258, radius: 300, status: "Ativo" },
        { id: 386, name: "Antonio Alves de Santana Junior", type: "F", document: "779.731.195-15", contact: "Antonio Alves de Santana Junior - antoniojr.perito@gmail.com; antonio.vistoria@hotmail.com - (71) 99686-6212 / (71) 30-34-2130 / (71) 98789-1473 / (71) 99178-0390", service: "Colaborador", address: "Itapuã - Salvador - BA", latitude: -12.942418, longitude: -38.35874, radius: 300, status: "Ativo" },
        { id: 387, name: "Ricardo Alderico de Jesus Croccetti", type: "F", document: "313.693.058-42", contact: "Ricardo Alderico de Jesus Croccetti - ricardocroccetti01@gmail.com - (11) 947827218 / (11) 2458-4379", service: "Colaborador", address: "Parque Continental II - Guarulhos - SP", latitude: -23.429809, longitude: -46.5528131, radius: 300, status: "Ativo" },
        { id: 388, name: "Livio Ricardo Caçapietra da Silva", type: "F", document: "813.644.400-59", contact: "Livio Ricardo Caçapietra da silva - sec.livio@gmail.com - (55) 99720-6965 / (55) 99949-3195", service: "Colaborador", address: "Parque Pinheiro Machado - Santa Maria - RS", latitude: -29.6976916, longitude: -53.8672432, radius: 300, status: "Ativo" },
        { id: 389, name: "Porto Inspeções e Transportes Ltda", type: "J", document: "39.841.439/0001-82", contact: "Rafael Bento Silveira antunez - portoinspecoes@gmail.com - (51) 98137-5542", service: "Colaborador", address: "Teresópolis - Porto Alegre - RS", latitude: -30.0827456, longitude: -51.2090161, radius: 300, status: "Ativo" },
        { id: 390, name: "Rildo Lenno dos Santos Nazare", type: "F", document: "490.184.262-53", contact: "Rildo Lenno dos Santos Nazare - rildonazare@gmail.com - (11) 98932-4244 / (11) 99244-5245", service: "Colaborador", address: "Pedreira - Belém - PA", latitude: -1.4256402, longitude: -48.4698333, radius: 300, status: "Ativo" },
        { id: 391, name: "MARCELO EUGENIO LEITE DA SILVA", type: "J", document: "37.337.072/0001-39", contact: "MARCELO EUGENIO LEITE DA SILVA - marceloeugenio01@hotmail.com; marcelo.comissario975@gmail.com - (11) 97277-1312", service: "Colaborador", address: "Vila Carmosina - São Paulo - SP", latitude: -23.540372, longitude: -46.4541709, radius: 300, status: "Ativo" },
        { id: 392, name: "Sílvio César Aguiar Resende", type: "F", document: "152.634.507-29", contact: "Sílvio César Aguiar Resende - silvio.resende29@hotmail.com - (24) 98101-4031", service: "Colaborador", address: "Colônia Santo Antônio - Barra Mansa - RJ", latitude: -22.5353734, longitude: -44.2065534, radius: 300, status: "Ativo" },
        { id: 393, name: "Vitor Giangarelli da Silva", type: "F", document: "396.351.148-69", contact: "Vitor Giangarelli da Silva - roadreguladora@hotmail.com - (11) 97766-2153", service: "Colaborador", address: "Vila Granada - ASSIS - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 394, name: "Marcos André Izidoro", type: "F", document: "274.198.848-03", contact: "Marcos Andre Izidoro - izidorovistoria@gmail.com - (11) 97280-1429 / (11) 95424-9985", service: "Colaborador", address: "Jardim Robru - São Paulo - SP", latitude: -23.5220964, longitude: -46.4122035, radius: 300, status: "Ativo" },
        { id: 395, name: "F DE A B CARVALHO SERVICOS", type: "J", document: "21.473.008/0001-45", contact: "Franklin de Alencar Basto Carvalho - franklinalencar.to@gmail.com - (63) 99258-3641", service: "Colaborador", address: "LOTEAMENTO MARTINS JORGE - ARAGUAINA - TO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 396, name: "Luiz Antônio Reichert", type: "F", document: "005.921.499-60", contact: "Luiz Antônio Reichert - luiz.reichert@gmail.com - (47) 99279-7976", service: "Colaborador", address: "Tapajós  - Indaial - SC", latitude: -26.904437, longitude: -49.2468122, radius: 300, status: "Ativo" },
        { id: 397, name: "Alberto Guimarães Gomes", type: "F", document: "361.070.695-34", contact: "Alberto Guimarães Gomes - albertogomesfsa1@hotmail.com - (75) 99128-6564 / (75) 99139-4201", service: "Colaborador", address: "Brasilia - Feira de Santana - BA", latitude: -12.2666487, longitude: -38.9505934, radius: 300, status: "Ativo" },
        { id: 398, name: "Gonçalo da Silva", type: "F", document: "039.947.841-82", contact: "Gonçalo Silva - goncalosilva1418@gmail.com - (65) 99916-7939 / (65) 99645-7279", service: "Colaborador", address: "Ranchão - Nova Mutum - MT", latitude: -13.8247322, longitude: -55.7028455, radius: 300, status: "Ativo" },
        { id: 399, name: "Sérgio Adriano Eugênio", type: "F", document: "204.119.518-58", contact: "Sérgio Adelino Eugênio - sergio.eugenio@dex.co - (14) 3262-8243 / (14) 3262-8209", service: "Colaborador", address: "Agudos - SP", latitude: -22.4719836, longitude: -48.9884476, radius: 300, status: "Ativo" },
        { id: 400, name: "JC WAGNER", type: "J", document: "10.718.249/0001-90", contact: "Cristiano Wagner - cristianoperito@uol.com.br - (51) 99864-5184 / (49) 9951-1754 / (51) 98686-0748 / (51) 99932-5797", service: "Colaborador", address: "Moradas da Colina - Guaiba - RS", latitude: -30.1274513, longitude: -51.3404095, radius: 300, status: "Ativo" },
        { id: 401, name: "Maycon Wagner", type: "F", document: "118.176.719-95", contact: "Maycon Wagner - mayconjrwagner@gmail.com - (51) 99864-5184 / (49) 99951-1754 / (51) 98686-0748 / (51) 99932-5797", service: "Colaborador", address: "Industrial  - Concórdia - SC", latitude: -25.3705342, longitude: -57.5242112, radius: 300, status: "Ativo" },
        { id: 402, name: "Junior Clei Wagner", type: "F", document: "028.870.179-85", contact: "Junior Clei Wagner - juniorclei@uol.com.br - (51) 99864-5184 / (51) 98686-0748 / (51) 99932-5797", service: "Colaborador", address: "Parque Eldorado - Eldorado do Sul - RS", latitude: -30.1107923, longitude: -51.6242395, radius: 300, status: "Ativo" },
        { id: 403, name: "Pedro Silvio Bueno", type: "J", document: "30.892.688/0001-22", contact: "Pedro Silvio Bueno - megasoscargas@gmail.com;pedrobuenomt@gmail.com - (65) 99978-7703 / (65) 99210-4966 / (65) 98135-1280 / (65) 99223-0265 / André L. Bueno - (65) 99650-5692 / (65) 99205-0198", service: "Colaborador", address: "São João Del Rey - Cuiabá - MT", latitude: -15.6163177, longitude: -56.0079869, radius: 300, status: "Ativo" },
        { id: 404, name: "Antônio Carlos Rodrigues da Silva", type: "F", document: "011.865.471-38", contact: "Antônio Carlos Rodrigues da Silva - antonio.cmreguladora@gmail.com - (63) 99966-6745 / (63) 99241-0220 / (63) 98111-1229", service: "Colaborador", address: "Vila Goias - Araguaína - TO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 405, name: "Sandra Cristina de Freitas", type: "F", document: "962.002.359-53", contact: "Sandra Cristina - sandra2010vitoriadaconquista@gmail.com - (77) 99928-5811 / (41) 99212-5970", service: "Colaborador", address: "Barreirinhas - Barreiras - BA", latitude: -12.1371913, longitude: -45.0066827, radius: 300, status: "Ativo" },
        { id: 406, name: "Breno de Oliveira Pinto", type: "J", document: "36.145.552/0001-35", contact: "Breno de Oliveira Pinto - breno.inspecoes@gmail.com - (77) 99942-7368 / (77) 99903-6979", service: "Colaborador", address: "Ouro Branco	 - Barreiras - BA", latitude: -12.1484969, longitude: -44.9837454, radius: 300, status: "Ativo" },
        { id: 407, name: "Fabio Lopes da Silva", type: "F", document: "157.669.128-46", contact: "Fabio da Silva - fabio.da.silva2018@gmail.com - (11) 96932-9017", service: "Colaborador", address: "Jardim Umuarama - São Paulo - SP", latitude: -23.1045544, longitude: -47.2043652, radius: 300, status: "Ativo" },
        { id: 408, name: "Jeovan Rodrigues Póss", type: "F", document: "007.303.249-23", contact: "Jeovan Rodrigues Póss - wr.vistorias@gmail.com; jeovangui@gmail.com - (41) 99104-9657 / (27) 99786-7472 / (27) 99787-2023", service: "Colaborador", address: "Coophalis  - Rondonópolis  - MT", latitude: -16.4788512, longitude: -54.6119098, radius: 300, status: "Ativo" },
        { id: 409, name: "Lucas da Costa de Matos", type: "J", document: "44.434.826/0001-34", contact: "Lucas Matos - sinistro@controllarecomissaria.com - (11) 98865-2208 / Lucas - aguiasvistorias@gmail.com - (11) 98862-2208", service: "Colaborador", address: "Jardim Piratininga - Sorocaba - SP", latitude: -23.4956309, longitude: -47.4318637, radius: 300, status: "Ativo" },
        { id: 410, name: "Anilton Ferreira da Silva", type: "F", document: "950.867.576-49", contact: "Anilton Ferreira - aniltoncomissario@gmail.com - (38) 99990-8800", service: "Colaborador", address: "Major Prates - Montes Claros - MG", latitude: -16.7479525, longitude: -43.8783718, radius: 300, status: "Ativo" },
        { id: 411, name: "CELSO LUIZ BATISTA", type: "J", document: "39.704.980/0001-49", contact: "CELSO LUIZ BATISTA - celso.clbprestadora@gmail.com - (48) 99838-9990", service: "Colaborador", address: "Ingleses do Rio Vermelho - Florianópolis - SC", latitude: -27.4399071, longitude: -48.401143, radius: 300, status: "Ativo" },
        { id: 412, name: "Atalaia Reguladora e Logística de Seguros Ltda", type: "J", document: "33.257.664/0001-90", contact: "Central - centralatalaia@gmail.com - (65) 99962-9297 / Corporativo - atalaiasurvey@gmail.com - (65) 99962-9297 / Freizer - freizerxavila@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Dom Aquino - Cuiabá - MT", latitude: -15.6092584, longitude: -56.0937074, radius: 300, status: "Ativo" },
        { id: 413, name: "Ramos Delgado de Oliveira", type: "J", document: "26.741.492/0001-60", contact: "Ramos Oliveira - rdoliveira2001@yahoo.com.br - (31) 99172-1025 / (31) 98782-4462", service: "Colaborador", address: "Centro - Jaboticatubas - MG", latitude: -19.5189417, longitude: -43.7447263, radius: 300, status: "Ativo" },
        { id: 414, name: "André de França Gonçalves", type: "F", document: "371.522.948-95", contact: "André - andregoncalve2@outlook.com - (11) 97218-1879", service: "Colaborador", address: "Jardim Flor de Maio - São Paulo - SP", latitude: -23.4317376, longitude: -46.5745582, radius: 300, status: "Ativo" },
        { id: 415, name: "Caique Albuquerque Ferreira", type: "F", document: "019.817.152-82", contact: "Caique Albuquerque Ferreira - cafferreira123@gmail.com - (68) 99990-7586", service: "Colaborador", address: "Conjunto Univercitário - Rio Branco - AC", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 416, name: "Judson Luiz Carvalho da Silva Coenga", type: "F", document: "735.371.871-49", contact: "Judson Luiz Carvalho da Silva Coenga - atalaiasurvey@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Reserva Celeste - Sinop - MT", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 417, name: "Vinicius de Benevides Guimaraes", type: "F", document: "333.718.178-30", contact: "Vinicius de Benevides Guimaraes - atalaiasurvey@gmail.com - (11) 96866-7018", service: "Colaborador", address: "São João Batista - Guarulhos - SP", latitude: -23.4671139, longitude: -46.5296428, radius: 300, status: "Ativo" },
        { id: 418, name: "João Vitor Gracia Bernal", type: "F", document: "058.826.071-16", contact: "João Vitor Gracia Bernal - atalaiasurvey@gmail.com - (67) 98172-5963", service: "Colaborador", address: "Morada Verde - Campo Grande - MS", latitude: -20.4152123, longitude: -54.5870094, radius: 300, status: "Ativo" },
        { id: 419, name: "Cleversaon Brandão Costa", type: "F", document: "001.292.382-60", contact: "Cleversaon Brandão Costa - atalaiasurvey@gmail.com - (91) 98275-8858", service: "Colaborador", address: "Centro - Ananindeua - PA", latitude: -1.3660352, longitude: -48.3752442, radius: 300, status: "Ativo" },
        { id: 420, name: "Claudio Ribeiro Boa Ventura", type: "F", document: "966.623.796-20", contact: "Claudio Ribeiro Boa Ventura - atalaiasurbey@gmail.com - (34) 99664-7810", service: "Colaborador", address: "Custódio Pereira - Uberlândia - MG", latitude: -18.8925756, longitude: -48.2457844, radius: 300, status: "Ativo" },
        { id: 421, name: "José Thiago Machado Serrano", type: "F", document: "080.065.324-60", contact: "José Thiago Machado Serrano - atalaiasurvey@gmail.com - (51) 99675-7496", service: "Colaborador", address: "Igara - Canoas - RS", latitude: -29.8976487, longitude: -51.1571047, radius: 300, status: "Ativo" },
        { id: 422, name: "Nilton Rocha Gomes", type: "F", document: "621.136.661-20", contact: "Nilton Rocha Gomes - atalaiasurvey@gmail.com - (62) 00000-0000", service: "Colaborador", address: "Jardim Mato Grosso - Rondonópolis - MT", latitude: -16.4820669, longitude: -54.6152526, radius: 300, status: "Ativo" },
        { id: 423, name: "Paulo Fgner da Silva Ávila", type: "F", document: "812.041.401-20", contact: "Paulo Fgner da Silva Ávila - atalaiasurvey@gmail.com - (65) 99224-3948", service: "Colaborador", address: "Jardim Alvorada - Cuiabá - MT", latitude: -13.6527657, longitude: -57.8945562, radius: 300, status: "Ativo" },
        { id: 424, name: "Fábio Daniel Santos", type: "F", document: "994.917.101-68", contact: "Fábio Daniel Santos - atalaiasurvey@gmail.com - (65) 99222-6455", service: "Colaborador", address: "Jardim Florianópolis - Cuiabá - MT", latitude: -15.5483713, longitude: -56.0805961, radius: 300, status: "Ativo" },
        { id: 425, name: "Max Wender Vergílio", type: "F", document: "035.643.901-11", contact: "Max Wender Vergílio - atalaiasurvey@gmail.com - (63) 99215-4079", service: "Colaborador", address: "Park do Lago - Araguaina - TO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 426, name: "ELIZABETH APARECIDA COSTA", type: "J", document: "43.327.977/0001-20", contact: "Valdir de Oliveira - valdir3mreg@gmail.com; aparecidacostaelizabeth@gmail.com - (66) 99626-8330 / (66) 99626-8331 / (66) 99218-5264 / (66) 99985-6108", service: "Colaborador", address: "Zona Rural - Cláudia - MT", latitude: 4.0445815, longitude: -74.8312101, radius: 300, status: "Ativo" },
        { id: 427, name: "J O da Silva Serviços", type: "J", document: "19.570.224/0001-67", contact: "Joelson Oliveira da Silva - joleiamjoliver@gmail.com - (92) 99409-0083 / (92) 99209-9887", service: "Colaborador", address: "Novo Aleixo - Manaus  - AM", latitude: -3.0548539, longitude: -59.9646563, radius: 300, status: "Ativo" },
        { id: 428, name: "Elidany Martins Cunha", type: "F", document: "744.722.752-87", contact: "Elidany Martins Cunha - danygeovanna1982 - (92) 99968-1203", service: "Colaborador", address: "Novo Aleixo - Manaus  - AM", latitude: -3.0548539, longitude: -59.9646563, radius: 300, status: "Ativo" },
        { id: 429, name: "Favero Adyson Bueno", type: "F", document: "380.873.608-93", contact: "Favero Adysson Bueno - faverobueno098@gmail.com - (11) 98261-8120 / (11) 5824-8672", service: "Colaborador", address: "Jardim Miriam - São Paulo - SP", latitude: -23.6810039, longitude: -46.6396596, radius: 300, status: "Ativo" },
        { id: 430, name: "Lucas Budnhak da Silva", type: "F", document: "106.388.619-85", contact: "Lucas Budnhak da Silva - lucasbudnhaks@hotmail.com - (66) 99673-5072 / (65) 99210-4966 / (65) 99249-8516", service: "Colaborador", address: "Industrial Norte - Nova Mutum - MT", latitude: -9.2847915, longitude: -64.5558693, radius: 300, status: "Ativo" },
        { id: 431, name: "Wemerson Bruno Soares Dutra", type: "F", document: "065.284.646-77", contact: "Wemerson Bruno Soares Dutra - websoares@bol.com.br - (38) 99903-8380 / (11) 98862-2208", service: "Colaborador", address: "Interlagos - Montes Claros - MG", latitude: -16.7151983, longitude: -43.8304803, radius: 300, status: "Ativo" },
        { id: 432, name: "Bruno Franklin Santos de Almeida", type: "F", document: "102.010.476-75", contact: "Bruno Franklin Santos de Almeida - bruninsantos0910@gmail.com - (34) 99696-2540 / (11) 98862-2208", service: "Colaborador", address: "Jardim Brasilia  - Uberlândia  - MG", latitude: -18.8981145, longitude: -48.3022523, radius: 300, status: "Ativo" },
        { id: 433, name: "Paulo César Gonçalves Coelho", type: "F", document: "078.535.734-30", contact: "Paulo César Gonçalves Coelho - atalaiasurvey@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Caetés I - Abreu e Lima - PE", latitude: -7.9161103, longitude: -34.9229001, radius: 300, status: "Ativo" },
        { id: 434, name: "Fatorial Serviços Administrativos ltda", type: "J", document: "12.436.808/0001-03", contact: "Fábio Appel - fappelmga@hotmail.com - (44) 99972-6054", service: "Colaborador", address: "Gleba Palhano - Londrina - PR", latitude: -23.3294303, longitude: -51.1854217, radius: 300, status: "Ativo" },
        { id: 435, name: "Alceu Gasparello", type: "F", document: "402.907.519-34", contact: "Alceu Gasparello - fappelmga@hotmail.com - (41) 99633-7950", service: "Colaborador", address: "Cascavel - PR", latitude: -24.9554996, longitude: -53.4560544, radius: 300, status: "Ativo" },
        { id: 436, name: "Márcio Braga Leite", type: "F", document: "602.230.730-91", contact: "Márcio Braga Leite - marciobragaleite@gmail.com - (41) 99667-9102", service: "Colaborador", address: "Centro - Distrito Panema - Santa Mariana - PR", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 437, name: "Sérgio Chirolli", type: "F", document: "845.668.849-53", contact: "Sergio Chirolli - sergiochirolli@hotmail.com; chirilli1975@gmail.com - (91) 99280-1323", service: "Colaborador", address: "Ipixuna  - PA", latitude: -4.7676675, longitude: -52.5033973, radius: 300, status: "Ativo" },
        { id: 438, name: "Gilmar Alves Castro", type: "F", document: "249.853.502-06", contact: "Gilmar Alves Castro - castro.cmreguladora@gmail.com - (63) 99966-6745 / (63) 99241-0220 / (63) 98111-1229", service: "Colaborador", address: "Setor Central - Angico - TO", latitude: -16.6295559, longitude: -49.2520974, radius: 300, status: "Ativo" },
        { id: 439, name: "Edicarlos Alves Correia", type: "F", document: "956.621.201-10", contact: "Edicarlos Alves Correia - edicarlos.cmreguladora@gmail.com - (63) 99966-6745 / (63) 99241-0220 / (63) 98111-1229", service: "Colaborador", address: "Lago Azul 1 - Araguaína - TO", latitude: -7.2172695, longitude: -48.1863128, radius: 300, status: "Ativo" },
        { id: 440, name: "Gilberto Francisco Vieira", type: "F", document: "731.187.021-68", contact: "Gilberto Francisco Vieira - gilberto.cmreguladora@gmail.com - (63) 99966-6745 / (63) 99241-0220 / (63) 98111-1229", service: "Colaborador", address: "Loteamento Araguaína Sul - Araguaína - TO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 441, name: "Bruno Dari Ottonelli Neto", type: "F", document: "057.782.873-80", contact: "Bruno Dari Ottonelli Neto - bruno.cmreguladora@gmail.com - (63) 99966-6745 / (63) 99241-0220 / (63) 98111-1229", service: "Colaborador", address: "Catumbi - Balsas - MA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 442, name: "Gilson Maciel de Sousa", type: "F", document: "992.742.211-34", contact: "Gilson Maciel de Sousa - gilson.cmreguladora@gmail.com - (63) 99966-6745 / (63) 99241-0220 / (63) 98111-1229", service: "Colaborador", address: "Vila Planalto - Wanderlândia - TO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 443, name: "Valter Menon ME", type: "J", document: "16.794.853/0001-82", contact: "Menon - menon-menon@hotmail.com - (11) 94748-6007", service: "Colaborador", address: "Presidente Altino - Osasco - SP", latitude: -23.5312344, longitude: -46.7617426, radius: 300, status: "Ativo" },
        { id: 444, name: "Marcelo Romualdo de Paula", type: "F", document: "021.280.727-78", contact: "Alexssandro Ribeiro - alex.sandro1977@gmail.com - (24) 99917-9859 / (24) 98101-4031", service: "Colaborador", address: "Jardim Amália - Volta Redonda - RJ", latitude: -22.5103794, longitude: -44.0796095, radius: 300, status: "Ativo" },
        { id: 445, name: "Leandro Tavares de Mello", type: "F", document: "000.000.000-00", contact: "Leandro Mello - ltoliveira36@gmail.com - (24) 99969-7777", service: "Colaborador", address: "Sessenta - Volta Redonda - RJ", latitude: -22.5255467, longitude: -44.0947689, radius: 300, status: "Ativo" },
        { id: 446, name: "Gabriel Lemes Pereira", type: "F", document: "091.623.186-08", contact: "Alexssandro Ribeiro - alex.sandro1977@gmail.com - (24) 99917-9859 / (24) 98101-4031", service: "Colaborador", address: "Rio do Peixe - Três Corações  - MG", latitude: -21.6868932, longitude: -45.2518532, radius: 300, status: "Ativo" },
        { id: 447, name: "Heleno fernandes Teixeira Neto", type: "F", document: "128.348.486-29", contact: "Alexssandro Ribeiro - alex.sandro1977@gmail.com - (24) 99917-9859 / (24) 98101-4031", service: "Colaborador", address: "Três Corações  - MG", latitude: -21.695625, longitude: -45.2543675, radius: 300, status: "Ativo" },
        { id: 448, name: "Valter Roberto de C. Januário", type: "F", document: "107.610.908-00", contact: "Valter - valterrcarvalho67@gmail.com - (11) 99609-9809", service: "Colaborador", address: "Vila Euthalia - São Paulo - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 449, name: "João Felipe Ferreira Bezerra", type: "F", document: "330.004.488-02", contact: "João Felipe - joao.felipe@serraecompany.com.br - (11) 95664-0282", service: "Colaborador", address: "Jardim Guanca - São Paulo - SP", latitude: -23.4998658, longitude: -46.569704, radius: 300, status: "Ativo" },
        { id: 450, name: "ALWAYS VISTORIAS", type: "J", document: "46.205.362/0001-10", contact: "Francisco das Chagas Oliveira Filho - kfu87@hotmail.com - (88) 99729-9090 / (88) 98115-4691", service: "Colaborador", address: "Renato Parente - Sobral - CE", latitude: -3.6574927, longitude: -40.3866624, radius: 300, status: "Ativo" },
        { id: 451, name: "Ramom Beretta", type: "J", document: "36.976.585/0001-27", contact: "Ramom Beretta - ramom.beretta@gmail.com - (48) 99190-3565 / (48) 99190-3565", service: "Colaborador", address: "Paulo de Frontin - Criciúma - SC", latitude: -28.6856432, longitude: -49.3849418, radius: 300, status: "Ativo" },
        { id: 452, name: "Fernanda D Ambros", type: "F", document: "084.350.049-29", contact: "Fernanda D Ambros - dambrosfernanda9@gmail.com - (45) 98403-1442 / (45) 99824-3841", service: "Colaborador", address: "Santa Cruz - Cascavel - PR", latitude: -24.9571529, longitude: -53.5018868, radius: 300, status: "Ativo" },
        { id: 453, name: "Paulo Victor De Freitas Pereira", type: "F", document: "123.102.667-79", contact: "Paulo Victor De Freitas Pereira - alex.sandro1977@gmail.com - (24) 99917-9859 / (24) 98101-4031", service: "Colaborador", address: "São José das palmeiras  - Volta Redonda  - RJ", latitude: -22.2304535, longitude: -43.7033227, radius: 300, status: "Ativo" },
        { id: 454, name: "Valdir de Jesus Junior", type: "J", document: "46.237.686/0001-30", contact: "Valdir de Jesus Junior - vjjr2@hotmail.com - (13) 3301-8379 / (13) 97404-6404 / (13) 99671-1453 / (13) 97404-6404", service: "Colaborador", address: "Areia Branca - Santos - SP", latitude: -23.9462483, longitude: -46.3735322, radius: 300, status: "Ativo" },
        { id: 455, name: "Nieliton Cardoso Coelho", type: "F", document: "046.906.423-46", contact: "Nieliton - nieliton.coelho2021@hotmail.com - (98) 98165-3007", service: "Colaborador", address: "Vila Luizão  - São Luiz  - MA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 456, name: "Paulo Vinincius Simões de Araujo", type: "F", document: "002.286.044-43", contact: "Paulo Vinincius Simões de Araujo - joncpmartins@gmail.com - (81) 99901-5464", service: "Colaborador", address: "Curado III - Jaboatão dos Guararapes - PE", latitude: -8.0751115, longitude: -35.0129702, radius: 300, status: "Ativo" },
        { id: 457, name: "Josemario Alexandre da Silva", type: "F", document: "013.350.914-16", contact: "Josemario Alexandre da Silva - joncpmartins@gmail.com - (81) 98865-1488", service: "Colaborador", address: "Curado III - Jaboatão dos Guararapes - PE", latitude: -8.0751115, longitude: -35.0129702, radius: 300, status: "Ativo" },
        { id: 458, name: "Alexssander Emanoel Ferreira Domingos", type: "F", document: "142.530.836-84", contact: "Alexssander Emanoel Ferreira Domingos - welton.wreguladora@gmail.com - (32) 99962-5753", service: "Colaborador", address: "Eldorado - Leopoldina - MG", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 459, name: "Marcio Ferreira Mota", type: "F", document: "302.429.908-43", contact: "Marcio Ferreira Mota - marciomota82@hotmail.com - (11) 94030-2038 / (11) 96549-9967", service: "Colaborador", address: "Cocaia - Guarulhos - SP", latitude: -23.4417743, longitude: -46.520053, radius: 300, status: "Ativo" },
        { id: 460, name: "Everton Gustavo Schneider", type: "F", document: "014.411.170-59", contact: "Everton Gustavo Schneider - evertongustavoschneider86@gmail.com - (54) 99692-3633", service: "Colaborador", address: "Centro - Marcelino Ramos - RS", latitude: -27.5023476, longitude: -51.9025341, radius: 300, status: "Ativo" },
        { id: 461, name: "Gustavo Pegorini Hollerweger", type: "F", document: "030.636.860-93", contact: "Gustavo Pegorini Hollerweger - guhollerweger@hotmail.com - (54) 99945-8266", service: "Colaborador", address: "Centro - Marcelino Ramos - RS", latitude: -27.5023476, longitude: -51.9025341, radius: 300, status: "Ativo" },
        { id: 462, name: "Paulo Henrique da Silva Correia Lima", type: "F", document: "040.002.201-01", contact: "Paulo Henrique da Silva Correia Lima - wr.vistorias@gmail.com; paulohenryquelima789@gmail.com - (27) 99786-7472 / (65) 99349-5117", service: "Colaborador", address: "Jardim Paula II - Várzea Grande  - MT", latitude: -15.6609399, longitude: -56.147883, radius: 300, status: "Ativo" },
        { id: 463, name: "Jhonathan Francisco Demarqui", type: "F", document: "099.157.779-57", contact: "Jhonathan Francisco Demarqui - wr.vistorias@gmail.com; jhonathanfrancisco@hotmail.com - (27) 99786-7472 / (41) 99778-7693 / (27) 99787-2023", service: "Colaborador", address: "Estados - Fazenda Rio Grande - PR", latitude: -25.6792806, longitude: -49.3248187, radius: 300, status: "Ativo" },
        { id: 464, name: "Renata Rodrigues Póss", type: "F", document: "055.487.739-25", contact: "Renata Rodrigues Póss - wr.vistorias@gmail.com - (27) 99786-7472 / (27) 99787-2023", service: "Colaborador", address: "Ilha dos Ayres - Vila Velha  - ES", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 465, name: "Robson Luiz Nascimento Cardoso", type: "F", document: "055.252.939-78", contact: "Robson Luiz Nascimento Cardoso - wr.vistorias@gmail.com; robsoncardosowr@gmail.com - (27) 99786-7472 / (41) 99801-9282 / (27) 99787-2023", service: "Colaborador", address: "Santa Terezinha - Fazenda Rio Grande - PR", latitude: -25.6607205, longitude: -49.3282074, radius: 300, status: "Ativo" },
        { id: 466, name: "Robson Rodarte Silva", type: "F", document: "704.144.326-49", contact: "Robson Rodarte Silva - lavrasmg.atendimento@gmail.com - (35) 99918-4863", service: "Colaborador", address: "Centenário - Lavras - MG", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 467, name: "Wagner Faria Fortes Junior", type: "J", document: "43.256.670/0001-86", contact: "Wagner Faria - wagnerfortesfortes@gmail.com - (21) 97009-0457 / (21) 98359-7320 / (21) 2148-9963", service: "Colaborador", address: "Irajá - Rio de Janeiro - RJ", latitude: -22.8351129, longitude: -43.3233619, radius: 300, status: "Ativo" },
        { id: 468, name: "Celso Guimarães Messenburger", type: "F", document: "363.034.610-34", contact: "Celso - celsogmessen@gmail.com - (53) 99142-7896", service: "Colaborador", address: "Três Vendas - Pelotas - RS", latitude: -31.7299969, longitude: -52.3438028, radius: 300, status: "Ativo" },
        { id: 469, name: "lucas de Jesus Ribeiro", type: "F", document: "061.942.191-65", contact: "Lucas - toninho.capela@hotmail.com - (44) 99921-7477 / (44) 98824-3292", service: "Colaborador", address: "Redenção  - PA", latitude: -8.0299327, longitude: -50.0309543, radius: 300, status: "Ativo" },
        { id: 470, name: "Jean Carlos Carvalho Marinho", type: "F", document: "969.985.475-87", contact: "Jean Carlos Carvalho Marinho - jsramosr@bol.com.br - (77) 99913-1500 / (77) 98117-9245", service: "Colaborador", address: "São Pedro - Barreiras - BA", latitude: -12.1302484, longitude: -45.0070947, radius: 300, status: "Ativo" },
        { id: 471, name: "Reginaldo Cristiano Bernabe", type: "J", document: "13.536.407/0001-80", contact: "Reginaldo Cristiano Bernabe - rcbvistorias@gmail.com - (43) 99197-5031 / (43) 99197-5031 / (44) 99860-5219", service: "Colaborador", address: "Jardim Alvorada - Maringá - PR", latitude: -23.3938415, longitude: -51.9138283, radius: 300, status: "Ativo" },
        { id: 472, name: "Odair Ramos Novaes", type: "F", document: "656.425.975-15", contact: "Odair Ramos Novaes - onovaes@hotmail.com - (77) 98821-7728 / (77) 99945-2773 / (77) 99927-0526", service: "Colaborador", address: "Brasil - Vitória da Comquista - BA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 473, name: "Jeison Pessoa Nunes", type: "F", document: "009.213.340-10", contact: "Jeison Pessoa Nunes - não informado - (65) 9962-9297 / (41) 99247-7669", service: "Colaborador", address: "Nossa Senha do Rosário - São José - SC", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 474, name: "Bloqueado Isac Genesis Pfister Gonçalves", type: "F", document: "373.044.728-98", contact: "Isac Pfister - isacpfister@hotmail.com - (11) 93729-9802", service: "Colaborador", address: "Cidade Líder - São Paulo - SP", latitude: -23.5627696, longitude: -46.4943334, radius: 300, status: "Ativo" },
        { id: 475, name: "Fernando Correia de Andrade", type: "J", document: "29.096.258/0001-15", contact: "Fernando Correia - fcorreiaa@hotmail.com - (34) 98410-3802", service: "Colaborador", address: "Parque Granada - Uberlândia - MG", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 476, name: "Adailto oliveira dos Santos", type: "J", document: "41.078.903/0001-72", contact: "Adailto oliveira dos Santos - adailtooliveira52@gmail.com - (24) 99996-4113 / (24) 99306-3212 / (24) 99916-8103", service: "Colaborador", address: "California - Volta Redonda  - RJ", latitude: -22.4856044, longitude: -44.0829415, radius: 300, status: "Ativo" },
        { id: 477, name: "Alan de Figueiredo Moreira", type: "F", document: "110.908.776-41", contact: "Alan de Figueiredo Moreira - alanfigueiredo62@gmail.com - (35) 99907-9124", service: "Colaborador", address: "São Cristóvão  - Pouso Alegre  - MG", latitude: -22.2873464, longitude: -45.9182963, radius: 300, status: "Ativo" },
        { id: 478, name: "Geyson Fabio Pereira dos Santos", type: "F", document: "899.609.474-91", contact: "Geyson Fabio Pereira dos Santos - joncpmartins@gmail.com - (81) 98525-0620", service: "Colaborador", address: "Curado III - Jaboatão dos Guararapes - PE", latitude: -8.0751115, longitude: -35.0129702, radius: 300, status: "Ativo" },
        { id: 479, name: "Guilherme Moraes", type: "F", document: "102.459.619-25", contact: "Guilherme - toninho.capela@hotmail.com - (44) 99921-7477 / (44) 98824-3292 / (66) 99942-0646", service: "Colaborador", address: "Guarantã do Norte  - MT", latitude: -9.9517992, longitude: -54.9098178, radius: 300, status: "Ativo" },
        { id: 480, name: "Rafael Moraes da Silva", type: "F", document: "006.692.949-00", contact: "Guilherme - toninho.capela@hotmail.com - (44) 99921-7477 / (66) 99942-0646", service: "Colaborador", address: "Redenção  - PA", latitude: -8.0299327, longitude: -50.0309543, radius: 300, status: "Ativo" },
        { id: 481, name: "Tiago Campos Ribeiro", type: "F", document: "041.478.762-50", contact: "Tiago Campos Ribeiro - tiagoribeirovistorias@gmail.com - (65) 99678-2171 / (93) 98406-6633 / (93) 98127-1704", service: "Colaborador", address: "Industrial Norte - Nova Mutum - MT", latitude: -9.2847915, longitude: -64.5558693, radius: 300, status: "Ativo" },
        { id: 482, name: "Paulo Afonso Vitorino Rodrigues", type: "F", document: "052.371.613-32", contact: "Paulo Afonso Vitorino - afonsopaulo253@gmail.com; afonsopaulo1818@outlook.com - (66) 99942-0646 / (93) 98127-2760", service: "Colaborador", address: "Jardim America - Novo Progresso - PA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 483, name: "Edney Costa Pinto", type: "F", document: "772.371.962-00", contact: "Guilherme - toninho.capela@hotmail.com - (44) 99921-7477 / (66) 99942-0646", service: "Colaborador", address: "Santarém - PA", latitude: -2.438489, longitude: -54.699611, radius: 300, status: "Ativo" },
        { id: 484, name: "Exata Reguladora de Sinistros Ltda", type: "J", document: "01.662.062/0001-21", contact: "Corporativo - exata@exataregulacao.com.br - (16) 3235-0663", service: "Colaborador", address: "Independência - Ribeirão Preto - SP", latitude: -21.1545554, longitude: -47.7867916, radius: 300, status: "Ativo" },
        { id: 485, name: "Venilson de Araújo Guimarães", type: "F", document: "040.839.838-84", contact: "Venilson de Araújo Guimarães - v.araujoguimaraes@gmail.com - (11) 99344-1534 / (11) 94644-4882 / (11) 96035-5000", service: "Colaborador", address: "Cidade Nova - Jundiaí - SP", latitude: -23.1893304, longitude: -46.8416912, radius: 300, status: "Ativo" },
        { id: 486, name: "Thalisson Godin Rodrigues", type: "F", document: "067.518.093-79", contact: "Thalisson Godin Rodrigues - thalissongodin@gmail.com - (88) 99943-6857", service: "Colaborador", address: "Dom José - Sobral - CE", latitude: -3.6891586, longitude: -40.3584823, radius: 300, status: "Ativo" },
        { id: 487, name: "Jonas de Magelia Mota Silva", type: "F", document: "327.689.918-30", contact: "Jonas de Magelia Mota Silva - jonasmagelia.comissario@gmail.com; jonas.magelia06@gmail.com - (11) 3564-6565 / (11) 99416-8349", service: "Colaborador", address: "Jardim Piratininga - São Paulo - SP", latitude: -23.5004749, longitude: -46.5344374, radius: 300, status: "Ativo" },
        { id: 488, name: "Gabriel Dias Cavalcante", type: "F", document: "467.663.208-85", contact: "Gabriel - gabrieldiascavalcante5@gmail.com - (11) 99899-2044", service: "Colaborador", address: "Parque Mandi - São Paulo - SP", latitude: -23.3467302, longitude: -46.0443352, radius: 300, status: "Ativo" },
        { id: 489, name: "Vagner de Araújo Guimarães", type: "F", document: "090.652.258-70", contact: "Vagner de Araújo Guimarães - atalaiasurvey@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Rio Verde - Santa Cruz do Capibaribe - PE", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 490, name: "Fabiano Francisco de Morais", type: "F", document: "033.162.361-71", contact: "Fabiano Francisco de Morais - atalaiasurvey@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Jardim América - Paraíso do Tocantins - TO", latitude: -10.1983945, longitude: -48.9026586, radius: 300, status: "Ativo" },
        { id: 491, name: "Ramon Augusto dos Santos", type: "F", document: "038.135.391-56", contact: "Ramon Augusto dos Santos - ramon.rmtransportes@hotmail.com - (65) 99908-3204 / (65) 99915-3945", service: "Colaborador", address: "Centro - Nova Mutum - MT", latitude: -13.8398331, longitude: -56.1006273, radius: 300, status: "Ativo" },
        { id: 492, name: "Ednaldo Gonçalves Alexandre", type: "F", document: "472.334.781-04", contact: "Ednaldo Gonçalves Alexandre - atalaiasurvey@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Condomínio Vila Jardim - Feira de Santana - BA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 493, name: "Manoel Tadim Neto", type: "F", document: "101.052.938-22", contact: "Manoel Tadim Neto - mtadimrepresentacoes@hotmail.com - (11) 99423-9914", service: "Colaborador", address: "Jardim Marília - São Paulo - SP", latitude: -23.211507, longitude: -47.2803843, radius: 300, status: "Ativo" },
        { id: 494, name: "Sueli de Fatima Pacci", type: "J", document: "22.356.001/0001-06", contact: "Ronaldo Adriano Fogari - ronaldofogari@hotmail.com - (17) 99220-3447 / (17) 99712-0684", service: "Colaborador", address: "Centro - Catanduva - SP", latitude: -21.1379462, longitude: -48.9758145, radius: 300, status: "Ativo" },
        { id: 495, name: "Tonhara Veras Guimaraes", type: "J", document: "31.702.161/0001-50", contact: "Tonhara Veras Guimaraes - tonvergui@gmail.com - (77) 99910-0933 / (77) 98115-1111 / (77) 99935-4671", service: "Colaborador", address: "Novo Horizonte - Barreiras - BA", latitude: -11.7635064, longitude: -45.8881985, radius: 300, status: "Ativo" },
        { id: 496, name: "Thiago dos Santos", type: "F", document: "085.021.186-76", contact: "Thiago dos Santos - thiagodsantos10@hotmail.com - (35) 99926-1874 / (38) 98818-9782", service: "Colaborador", address: "Parque Real  - Pouso Alegre  - MG", latitude: -22.2904867, longitude: -45.9268913, radius: 300, status: "Ativo" },
        { id: 497, name: "Diomar Rezende Cardoso", type: "J", document: "53.010.903/0001-10", contact: "Diomar Rezende Cardoso - diomarrezendecardoso@gmail.com - (13) 98808-7167 / (13) 3345-4710 / (13) 99143-8182", service: "Colaborador", address: "Marapé - Santos - SP", latitude: -23.9561464, longitude: -46.3474319, radius: 300, status: "Ativo" },
        { id: 498, name: "Vinicíus Silva Guedes", type: "F", document: "866.746.445-79", contact: "Clesio Guede - clesioguedesvistorias11@outlook.com - (75) 99908-4823 / (75) 99908-4823", service: "Colaborador", address: "Alagoinhas	 - BA", latitude: -12.133526, longitude: -38.420772, radius: 300, status: "Ativo" },
        { id: 499, name: "Antônio Eduardo Guimarães de Faria Silva", type: "F", document: "069.658.485-96", contact: "Clésio de Freitas Guedes - clesioguedesvistorias11@outlook.com; aeg.fariasilva@gmail.com - (75) 99908-4823 / (75) 99952-8422", service: "Colaborador", address: "Brotas - Salvador - BA", latitude: -12.9881887, longitude: -38.4896543, radius: 300, status: "Ativo" },
        { id: 500, name: "Eizandra Borba Schoartz", type: "F", document: "063.464.939-65", contact: "Eizandra Borba Schoartz - atalaiasurvey@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Tatuquara - Curitiba - PR", latitude: -25.5642128, longitude: -49.3335459, radius: 300, status: "Ativo" },
        { id: 501, name: "Fábio de Freitas", type: "F", document: "335.862.018-26", contact: "Fábio de Freitas - atalaiasurvey@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Vila Galvão - Guarulhos - SP", latitude: -23.4523388, longitude: -46.5620076, radius: 300, status: "Ativo" },
        { id: 502, name: "Gerson de Freitas Barros Rodrigues", type: "F", document: "026.525.856-14", contact: "Gerson Barros - gersonfbarros@yahoo.com.br - (33) 99951-8959", service: "Colaborador", address: "Lagoa Santa  - Governador Valadares - MG", latitude: -18.8461305, longitude: -41.9635341, radius: 300, status: "Ativo" },
        { id: 503, name: "Rosilândia de Campos", type: "F", document: "873.297.431-00", contact: "Atalaia - atalaiasurvey@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Centro - Nova Mutum - MT", latitude: -13.8398331, longitude: -56.1006273, radius: 300, status: "Ativo" },
        { id: 504, name: "Maria Cristina Alvarenga", type: "F", document: "087.324.978-06", contact: "Cristina - maria_c_is@hotmail.com - (19) 99722-2492", service: "Colaborador", address: "Mogi Mirim - SP", latitude: -22.433123, longitude: -46.958246, radius: 300, status: "Ativo" },
        { id: 505, name: "João Lucas da Silva Mendes", type: "F", document: "025.756.092-08", contact: "João Lucas da Silva Mendes - rcbvistorias@gmail.com - (93) 99113-1213", service: "Colaborador", address: "Industrial - Trairão - PA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 506, name: "Delair da Silva Cabral", type: "F", document: "017.291.209-11", contact: "Delair da Silva Cabral - rcbvistorias@gmail.com - (44) 99700-7354", service: "Colaborador", address: "Jd. Monte Rey - Maringá - PR", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 507, name: "João Adelar Borges", type: "F", document: "806.951.591-00", contact: "João Adelar Borges - rcbvistorias@gmail.com - (66) 99637-8106", service: "Colaborador", address: "Rural - Guarantã do Norte - MT", latitude: -10.0987075, longitude: -53.8314107, radius: 300, status: "Ativo" },
        { id: 508, name: "Janes Antonio Ribeiro", type: "F", document: "044.048.571-10", contact: "Janes Antonio Ribeiro - rcbvistorias@gmail.com - (93) 98429-5226", service: "Colaborador", address: "Moraes Almeida - Novo Progresso - PA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 509, name: "Alan França", type: "F", document: "942.758.151-49", contact: "Alan França - rcbvistorias@gmail.com - (67) 99265-5200", service: "Colaborador", address: "Jd Pioneira - Campo Grande - MS", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 510, name: "Josue Marcelo da Silva", type: "F", document: "028.053.219-95", contact: "Josué Marcelo da Silva - rcbvistorias@gmail.com - (44) 99180-7676", service: "Colaborador", address: "Jardim Tóquio - Maringá - PR", latitude: -23.384562, longitude: -51.9244497, radius: 300, status: "Ativo" },
        { id: 511, name: "Ozeias de Oliveira", type: "F", document: "019.420.252-62", contact: "Ozeias de Oliveira - rcbvistorias@gmail.com - (91) 98222-1076", service: "Colaborador", address: "Rural - Caracol - PA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 512, name: "Odair Jose Mota Debrawolly", type: "F", document: "057.487.491-73", contact: "Odair José Mota Debrawolly - rcbvistorias@gmail.com - (66) 99200-6272", service: "Colaborador", address: "Boa Nova - Alta Floresta - MT", latitude: -9.8814279, longitude: -56.0691694, radius: 300, status: "Ativo" },
        { id: 513, name: "Santo Inácio Contabilidade e agente de seguros", type: "J", document: "17.963.806/0001-88", contact: "José Washington Silva de Albuquerque - washington@aquirazpersonalcar.com.br - (85) 99192-0822", service: "Colaborador", address: "Mirante do Aquiraz - Aquiraz - CE", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 514, name: "Luciano Soares de Oliveira", type: "F", document: "181.638.128-42", contact: "Luciano Soares - soaresluciano149@gmail.com - (11) 95203-7512", service: "Colaborador", address: "Conjunto Habitacional Santa Etelvina II - São Paulo - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 515, name: "Saulo Gustavo Moreira", type: "F", document: "097.566.066-73", contact: "Saulo Gustavo Moreira - saulogustavomoreira@gmail.com - (37) 99963-6793 / (37) 99922-4138 ", service: "Colaborador", address: "Centro - Córrego Fundo - MG", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 516, name: "Joscimar Oliveira da Silva", type: "F", document: "336.881.628-46", contact: "Joscimar Oliveira da Silva - atalaiasurvey@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Jardim Residencial Villa Amato - Sorocaba - SP", latitude: -23.449422, longitude: -47.3818645, radius: 300, status: "Ativo" },
        { id: 517, name: "Vanderlei Antonio da Silva Filho", type: "F", document: "073.970.301-30", contact: "Vanderlei - franca@serraecompany.com.br - (11) 97464-2051", service: "Colaborador", address: "Redenção  - PA", latitude: -8.0299327, longitude: -50.0309543, radius: 300, status: "Ativo" },
        { id: 518, name: "Wanderley Azevedo Tertulino Filho", type: "F", document: "905.514.272-72", contact: "Wanderley Azevedo Tertulino Filho - atalaiasurvey@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Jd. América - Itaituba - PA", latitude: -4.2266488, longitude: -56.0128491, radius: 300, status: "Ativo" },
        { id: 519, name: "Wiglembergh Pereira da Silva", type: "J", document: "37.969.989/0001-56", contact: "Wiglembergh Pereira da Silva - wiglembergh_silva@hotmail.com - (93) 98413-7713", service: "Colaborador", address: "Centro - Trairão - PA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 520, name: "Willian dos Santos Nascimento", type: "F", document: "041.056.921-60", contact: "Willian dos Santos Nascimento - william.nascimento.5070@gmail.com; rcbvistorias@gmail.com - (67) 98133-2199", service: "Colaborador", address: "Campo Grande - Bataguassu - MS", latitude: -21.713474, longitude: -52.4219863, radius: 300, status: "Ativo" },
        { id: 521, name: "Wanderley Antonio da Silva Filho", type: "J", document: "52.767.989/0001-67", contact: "Wanderley Antonio da Silva Filho - wanderleyadsf@icloud.com - (93) 98100-4120", service: "Colaborador", address: "Zona Rural - Redenção - PA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 522, name: "Valdir de Oliveira", type: "F", document: "430.112.251-68", contact: "Valdir de Oliveira - valdir3mreg@gmail.com - (66) 99985-6108 / (66) 99626-8331 / (66) 99985-6108", service: "Colaborador", address: "Zona Rural - Sinop - MT", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 523, name: "Raner Moacir Moreira", type: "F", document: "094.113.786-41", contact: "Raner Moacir Moreira - ranermoreira@yahoo.com.br - (37) 9992-2413", service: "Colaborador", address: "Sion - Arcos - MG", latitude: -20.298483, longitude: -45.5377479, radius: 300, status: "Ativo" },
        { id: 524, name: "Paulo Victor De Freitas Pereira", type: "J", document: "48.395.894/0001-92", contact: "Paulo Victor De Freitas Pereira - paulovictorservreg@gmail.com - (24) 99865-3357 / (24) 99261-2280 / (24) 99269-5458", service: "Colaborador", address: "Aero Clube - Volta Redonda - RJ", latitude: -22.5026329, longitude: -44.0828062, radius: 300, status: "Ativo" },
        { id: 525, name: "Eloir Nogueira", type: "J", document: "50.202.690/0001-30", contact: "Eloir Nogueira - eloir2448lole@gmail.com - (42) 98827-2469 / (42) 99957-5509 / (42) 98883-8385", service: "Colaborador", address: "Industrial - Guarapuava - PR", latitude: -25.3264005, longitude: -51.4966196, radius: 300, status: "Ativo" },
        { id: 526, name: "André Felipe Arantes B. B. Peixoto", type: "J", document: "45.864.294/0001-38", contact: "André Felipe Arantes B. B. Peixoto - andre.peixoto@gmail.com - (11) 99888-6059", service: "Colaborador", address: "Jardim Veneza - Mogi das Cruzes - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 527, name: "Carlos André Rodrigues Godoi", type: "J", document: "55.847.744/0001-38", contact: "Carlos André Rodrigues Godoi - carlosandrevendas25@gmail.com - (82) 99660-1600", service: "Colaborador", address: "Santa Amélia - Maceió - AL", latitude: -9.5885348, longitude: -35.7752337, radius: 300, status: "Ativo" },
        { id: 528, name: "Helio Porfirio de Oliveira Junior", type: "F", document: "702.457.381-34", contact: "Helio Porfirio de Oliveira Junior - porfiriohelio8@gmail.com - (54) 99605-6279 / (63) 99120-4359 / (63) 98488-5804", service: "Colaborador", address: "Parque Residencial dos Cajueiros - Gurupi - TO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 529, name: "Richarlly Jerdon Alves Freitas", type: "F", document: "096.433.046-63", contact: "Richarlly Jerdon Alves Freitas - atalaiasurvey@gmail.com - (65) 99962-9297 / (65) 99622-7395", service: "Colaborador", address: "Jardim Alice - Governador Valadares - MG", latitude: -18.8901461, longitude: -41.961205, radius: 300, status: "Ativo" },
        { id: 530, name: "Felipe Garcia Fonseca", type: "F", document: "136.546.476-85", contact: "Felipe Garcia Fonseca - atalaiasurvey@gmail.com - (65) 99962-9297 / (65) 99622-7395", service: "Colaborador", address: "São João Batista - Santa Luzia - MG", latitude: -19.7694695, longitude: -43.8754957, radius: 300, status: "Ativo" },
        { id: 531, name: "Francisco Assis Gomes", type: "F", document: "037.701.263-78", contact: "Francisco Assis Gomes - atalaiasurvey@gmail.com - (65) 99962-9297 / (65) 99622-7395", service: "Colaborador", address: "Setor Central - Sítio Novo do Tocantins - TO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 532, name: "Kennedy Adriano Franco de Sousa", type: "F", document: "040.175.003-58", contact: "Kennedy Adriano Franco de Sousa - kennedyacademia@outlook.com - (63) 98427-8953", service: "Colaborador", address: "Aeroporto 02  - Colinas do Tocantins - TO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 533, name: "S F GOMES AUDITORIA LTDA", type: "J", document: "51.881.285/0001-58", contact: "Jose Claudio Chaves Gomes - josegomes.trs@gmail.com - (32) 98401-7713 / (32) 99128-0334", service: "Colaborador", address: "Benfica - Juiz de Fora - MG", latitude: -21.6902673, longitude: -43.4361424, radius: 300, status: "Ativo" },
        { id: 534, name: "Enis Alves Marcal", type: "J", document: "45.272.252/0001-08", contact: "Enis Alves Marcal - marcal.operacional@gmail.com - (34) 99270-4020 / (34) 99958-0221 / (34) 99270-4020", service: "Colaborador", address: "Centro - Uberlândia - MG", latitude: -18.9164008, longitude: -48.2748108, radius: 300, status: "Ativo" },
        { id: 535, name: "Romário Caetano Gonçalves", type: "F", document: "283.716.316-34", contact: "Romário Caetano Gonçalves - atalaiasurvey@gmail.com - (65) 99962-9297 / (65) 99622-7395", service: "Colaborador", address: "São Pedro - Juiz de fora - MG", latitude: -21.7708213, longitude: -43.3879244, radius: 300, status: "Ativo" },
        { id: 536, name: "Walstem Campos Pacheco", type: "F", document: "531.101.616-72", contact: "Walstem Campos Pacheco - atalaiasurvey@gmail.com - (65) 99962-9297 / (65) 99622-7395", service: "Colaborador", address: "Res. Vitória 2 - Montes Claros - MG", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 537, name: "Neidson Souza da Silva", type: "F", document: "964.755.525-34", contact: "Neidson Souza da Silva - atalaiasurvey@gmail.com - (65) 99962-9297 / (65) 99622-7395", service: "Colaborador", address: "Engenho Velho de Brotas - Salvador - BA", latitude: -12.9878992, longitude: -38.5014496, radius: 300, status: "Ativo" },
        { id: 538, name: "Thiago Cardoso Silva", type: "F", document: "066.657.916-45", contact: "Thiago Cardoso Silva - atalaiasurvey@gmail.com - (65) 99962-9297 / (65) 99622-7395", service: "Colaborador", address: "Panorama - Barbacena - MG", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 539, name: "Andrei Angelim Pinheiro", type: "F", document: "016.451.562-30", contact: "Andrei Angelim Pinheiro - andreiangelin14@gmail.com - (92) 99274-6089", service: "Colaborador", address: "Cidade Nova - Manaus - AM", latitude: -3.0299285, longitude: -59.9925943, radius: 300, status: "Ativo" },
        { id: 540, name: "Ricardo Plácido Martins", type: "J", document: "24.166.046/0001-43", contact: "Ricardo Plácido Martins - rpmartins10@gmail.com - (61) 99923-8681 / (61) 98445-3471 / (61) 3435-5045", service: "Colaborador", address: "Taguatinga Norte - Taguatinga - DF", latitude: -15.8030646, longitude: -48.0676008, radius: 300, status: "Ativo" },
        { id: 541, name: "Dirceu Ribeiro Junior", type: "F", document: "422.715.088-43", contact: "Dirceu Ribeiro Junior - atalaiasurvey@gmail.com - (65) 99962-9297 / (65) 99622-7395", service: "Colaborador", address: "Jardim Algodoal - Piracicaba - SP", latitude: -22.6928454, longitude: -47.6690605, radius: 300, status: "Ativo" },
        { id: 542, name: "Rafael Rodrigues Alves Teixeira", type: "F", document: "015.547.580-09", contact: "Rafael Rodrigues Alves Teixeira - atalaiasurvey@gmail.com - (65) 99962-9297 / (65) 99622-7395", service: "Colaborador", address: "Alto da Serra  - Serra Negra - SP", latitude: -22.6189681, longitude: -46.6775432, radius: 300, status: "Ativo" },
        { id: 543, name: "Renato dos Reia Silva", type: "J", document: "33.362.902/0001-27", contact: "Renato dos Reia Silva - srenato20@yahoo.com.br - (35) 99829-7628 / (35) 99117-4581", service: "Colaborador", address: "Primavera - Campanha - MG", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 544, name: "Robson Santos de Souza ", type: "J", document: "44.818.396/0001-54", contact: "Robson Santos de Souza - robson.s201584@gmail.com - (75) 98127-2817 / (75) 98179-9724 ", service: "Colaborador", address: "Calumbi  - Feira de Santana  - BA", latitude: -12.2536996, longitude: -38.9852769, radius: 300, status: "Ativo" },
        { id: 545, name: "Mateus Rocha de Souza", type: "F", document: "050.076.195-74", contact: "Freizer Ávila - atalaiasurvey@gmail.com - (65) 99962-9297 / (65) 99622-7395", service: "Colaborador", address: "Centro - Itarantim - BA", latitude: -15.6521538, longitude: -40.0602996, radius: 300, status: "Ativo" },
        { id: 546, name: "Alan Rodrigues Dos Santos ", type: "F", document: "314.926.198-84", contact: "Alan Rodrigues Dos Santos - alancomissariodeavaria@gmail.com - (11) 99717-8674 / (11) 96658-9981", service: "Colaborador", address: "Sítio dos Vianas - Santo André - SP", latitude: -23.7079643, longitude: -46.516271, radius: 300, status: "Ativo" },
        { id: 547, name: "SUL NORTE REGULADORA DE SINISTROS LTDA", type: "J", document: "48.260.828/0001-05", contact: "Carlos Roberto Nunes - carlosnunesr@gmail.com - (47) 99947-5755 / (47) 997621218", service: "Colaborador", address: "Aventureiro - Joinville - SC", latitude: -26.2435477, longitude: -48.8104675, radius: 300, status: "Ativo" },
        { id: 548, name: "JULIO CESAR MARTINS JUNIOR", type: "J", document: "44.521.401/0001-62", contact: "Julio Cesar - jjprontaresposta@gmail.com - (43) 99926-7183", service: "Colaborador", address: "Centro - Joaquim Távora - PR", latitude: -23.4999197, longitude: -49.923918, radius: 300, status: "Ativo" },
        { id: 549, name: "Murillo Oliveira da Silva", type: "F", document: "479.849.208-69", contact: "Murillo - murillocontrollare@gmail.com - (13) 99705-0562", service: "Colaborador", address: "Aparecida - Santos - SP", latitude: -23.9773977, longitude: -46.3076061, radius: 300, status: "Ativo" },
        { id: 550, name: "M N RESGATE LTDA", type: "J", document: "47.125.320/0001-31", contact: "Nilton Leones - cordeiroroocereais@hotmail.com - (66) 99607-9946 / (66) 99600-1610", service: "Colaborador", address: "Jardim Shangri-La - Cuiabá - MT", latitude: -14.7682746, longitude: -57.2816054, radius: 300, status: "Ativo" },
        { id: 551, name: "Rene Clement de Vasconcellos Esquia", type: "F", document: "608.053.820-20", contact: "Rene Clement de Vasconcellos Esquia - centralatalaia@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Nossa Senhora do Rosário - Santa Maria - RS", latitude: -29.6815476, longitude: -53.8174972, radius: 300, status: "Ativo" },
        { id: 552, name: "Felipe Barros da Silva ", type: "F", document: "108.735.044-10", contact: "Felipe Barros da Silva - centralatalaia@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Imaculada - Bayeux - PB", latitude: -7.1347358, longitude: -34.9231135, radius: 300, status: "Ativo" },
        { id: 553, name: "Ronaldo Maciel Leite", type: "J", document: "39.356.653/0001-43", contact: "Ronaldo Maciel Leite - tecnicaseg5@hotmail.com - (71) 98524-7105 / (77) 998166541", service: "Colaborador", address: "Xixá - Ibotirama - BA", latitude: -12.1664069, longitude: -43.2023614, radius: 300, status: "Ativo" },
        { id: 554, name: "Roger Enio Cloth", type: "J", document: "40.569.099/0001-61", contact: "Roger Enio Cloth - roger.cloth@gmail.com; retrex@retrex.com.br - (51) 98412-1348 / (51) 98949-8032", service: "Colaborador", address: "Santa Tereza - Porto Alegre - RS", latitude: -30.068408, longitude: -51.2286963, radius: 300, status: "Ativo" },
        { id: 555, name: "Lucas Coral Mendes", type: "J", document: "45.422.668/0001-65", contact: "Lucas Coral Mendes - lucascoral2@gmail.com - (16) 99118-9845 / (16) 992966857", service: "Colaborador", address: "Prolongamento Jardim Angela Rosa - Franca - SP", latitude: -20.5460484, longitude: -47.3785134, radius: 300, status: "Ativo" },
        { id: 556, name: "Ivagner Rodrigues Junior", type: "F", document: "007.544.781-90", contact: "Ivagner Rodrigues Junior - ivagnerjr@gmail.com - (67) 99881-5856", service: "Colaborador", address: "Caiçara - Campo Grande - MS", latitude: -20.4841794, longitude: -54.6512957, radius: 300, status: "Ativo" },
        { id: 557, name: "Francisco Rausch Tomazzoli ", type: "F", document: "024.198.330-40", contact: "Francisco Rausch Tomazzoli - plantao@expertisereguladora.com; administrativo@expertisereguladora.com; gabriel@expertisereguladora.com - (51) 99590-2002 / (51) 99641-6756 / (51) 996416756", service: "Colaborador", address: "Floresta - Dois Irmãos  - RS", latitude: -29.5766805, longitude: -51.0903326, radius: 300, status: "Ativo" },
        { id: 558, name: "Davi Walter Mauss dos Santos ", type: "F", document: "054.076.610-04", contact: "Davi Walter Mauss dos Santos - plantao@expertisereguladora.com; administrativo@expertisereguladora.com; gabriel@expertisereguladora.com - (51) 99590-2002 / (51) (51) 99641-6756 / (51) 996416756", service: "Colaborador", address: "Area Rural - Sapiranga - RS", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 559, name: "Antônio Adolar da Silveira ", type: "F", document: "000.936.620-25", contact: "Antônio Adolar da Silveira - plantao@expertisereguladora.com; administrativo@expertisereguladora.com; gabriel@expertisereguladora.com - (51) 99590-2002 / (51) 99641-6756 / (51) 996416756", service: "Colaborador", address: "Area Rural - Sapiranga - RS", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 560, name: "Daniel Rodrigues Reis ", type: "J", document: "53.354.489/0001-66", contact: "Daniel Rodrigues Reis - reisdaniel271mei@gmail.com - (94) 99060-6708", service: "Colaborador", address: "São José - Marabá - PA", latitude: -5.3687286, longitude: -49.1854568, radius: 300, status: "Ativo" },
        { id: 561, name: "RS Vistorias Previas e Comissaria de Avarias Ltda.", type: "J", document: "04.981.861/0001-59", contact: "Rudnei da Cunha Inacio - rsvistorias@gmail.com - (51) 99116-9567", service: "Colaborador", address: "Olaria - Canoas - RS", latitude: -29.9196174, longitude: -51.1250092, radius: 300, status: "Ativo" },
        { id: 562, name: "Cristian Alves de Oliveira", type: "J", document: "48.169.923/0001-06", contact: "Cristian Alves de oliveira - cristian.box459@zohomail.com - (11) 98130-2823 / (11) 960210898", service: "Colaborador", address: "Vera Cruz - Caçapava - SP", latitude: -23.1033198, longitude: -45.713908, radius: 300, status: "Ativo" },
        { id: 563, name: "Raul Santana Castelo Branco Filho", type: "F", document: "001.985.163-47", contact: "Raul Santana Castelo Branco Filho - raulregulador@gmail.com - (56) 99548-6666 / (56) 998624243", service: "Colaborador", address: "Vale Quem Tem - Teresina - PI", latitude: -5.0492033, longitude: -42.7381782, radius: 300, status: "Ativo" },
        { id: 564, name: "CRT REGULADORA DE SINISTRO LTDA", type: "J", document: "23.233.295/0001-41", contact: "Cleuber Rodrigues Tavares - cleuber2@hotmail.com - (64) 99322-3727 / (64) 98121-3809", service: "Colaborador", address: "Setor Paranaíba - Itumbiara - GO", latitude: -18.4239238, longitude: -49.2300834, radius: 300, status: "Ativo" },
        { id: 565, name: "Roque Enrique Borges do Bomfim", type: "J", document: "52.001.464/0001-16", contact: "Roque Enrique Borges do Bomfim - roque2017henrique@gmail.com - (82) 98149-3968", service: "Colaborador", address: "Centro - Porto Real do Colégio - AL", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 566, name: "Ivanes Maciel da Silva Julio", type: "F", document: "372.043.388-98", contact: "Ivanes Maciel da Silva Julio - rcbvistorias@gmail.com - (43) 99197-5031 / (44) 99860-5219", service: "Colaborador", address: "Setor Dona Marolina - Itumbiara - GO", latitude: -18.4094212, longitude: -49.2721883, radius: 300, status: "Ativo" },
        { id: 567, name: "TRANSPORTES DE MARCHI LTDA", type: "J", document: "04.056.209/0001-28", contact: "Otto Roberto Viecili da Silva - ottoviecili@gmail.com - (54) 99160-5438", service: "Colaborador", address: "Santa Helena - Marau - RS", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 568, name: "Jorge Carlos Araujo da Silva", type: "J", document: "18.668.522/0001-21", contact: "Jorge Carlos Araujo da Silva - j.araujo.sind@gmail.com - (11) 98489-1734 / (11) 987647256", service: "Colaborador", address: "Vila Itaberaba - São Paulo - SP", latitude: -23.4853742, longitude: -46.6935363, radius: 300, status: "Ativo" },
        { id: 569, name: "Roller Seguros Incorporadora e Representacoes Ltda", type: "J", document: "36.153.463/0001-30", contact: "Adauto Vinicius Prescinotti Rolim - roller.seguros@gmail.com - (35) 98429-9781 / (35) 99163-0094", service: "Colaborador", address: "Jardim Alvorada - Alfenas - MG", latitude: -21.4217407, longitude: -45.9692431, radius: 300, status: "Ativo" },
        { id: 570, name: "Bruno Pereira Ribeiro", type: "F", document: "116.961.534-17", contact: "Bruno Pereira Ribeiro - bruno08corporativa@gmail.com - (83) 99131-8976 / (83) 987503012", service: "Colaborador", address: "Mandacaru - João Pessoa - PB", latitude: -7.1049697, longitude: -34.8610982, radius: 300, status: "Ativo" },
        { id: 571, name: "Matheus Henrique Lemes Carvalho", type: "J", document: "34.524.563/0001-09", contact: "Matheus Henrique Lemes Carvalho - carvalhos.prestadora@gmail.com - (63) 99281-3255", service: "Colaborador", address: "Senador - Araguaína - TO", latitude: -7.1747113, longitude: -48.2218975, radius: 300, status: "Ativo" },
        { id: 572, name: "Fabiano Candido Dias", type: "F", document: "941.917.431-04", contact: "Fabiano Candido Dias - centralatalaia@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Centro - Costa Rica - MS", latitude: -18.5287045, longitude: -53.1562114, radius: 300, status: "Ativo" },
        { id: 573, name: "Evandro Longo", type: "F", document: "514.473.980-68", contact: "Evandro Longo - centralatalaia@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Água Branca - São Paulo - SP", latitude: -23.5212579, longitude: -46.6885155, radius: 300, status: "Ativo" },
        { id: 574, name: "Karen Naicy Goncalves dos Santos Martins", type: "F", document: "041.580.651-86", contact: "Cleuber Rodrigues Tavares - cleuber2@hotmail.com - (64) 99322-3727 / (64) 99282-3557", service: "Colaborador", address: "Lorena - Maurilândia - GO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 575, name: "Leonardo Tavares dos Santos", type: "F", document: "054.020.331-96", contact: "Cleuber Rodrigues Tavares - cleuber2@hotmail.com - (64) 99322-3727 / (64) 98121-3809", service: "Colaborador", address: "Lorena - Maurilândia - GO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 576, name: "Cleber Patrick Rodrigues Tavares", type: "F", document: "749.812.771-72", contact: "Cleuber Rodruigues Tavares - cleuber2@hotmail.com - (64) 99322-3727 / (64) 99263-2213", service: "Colaborador", address: "Centro - Itumbiara - GO", latitude: -18.421555, longitude: -49.2198911, radius: 300, status: "Ativo" },
        { id: 577, name: "Luis de Almeida Cardoso Junior ", type: "F", document: "021.113.881-90", contact: "Cleuber Rodrigues Tavares - cleuber2@hotmail.com - (64) 99322-3727 / (64) 99268-0744", service: "Colaborador", address: "Setor Paranaíba - Itumbiara - GO", latitude: -18.4239238, longitude: -49.2300834, radius: 300, status: "Ativo" },
        { id: 578, name: "Gabriel Juvêncio Ribeiro", type: "F", document: "138.485.316-23", contact: "Cleuber Rodrigues Tavares - cleuber2@hotmail.com - (34) 99188-3143", service: "Colaborador", address: "Residencial jardim das Palmeiras - Araporã - MG", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 579, name: "Geovana Pires", type: "F", document: "129.480.516-90", contact: "Cleuber Rodrigues Tavares - ccleuber2@hotmail.com - (34) 99661-2715", service: "Colaborador", address: "Residencial jardim das Palmeiras - Araporã - MG", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 580, name: " Luciano Aparecido Peça Pereira ", type: "F", document: "165.524.448-50", contact: "Angelo - angeloolivan1705@gmail.com - (18) 99608-0611", service: "Colaborador", address: "Jardim do Trevo - Araçatuba - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 581, name: "Filipe Augusto Spadao Antunes", type: "F", document: "392.145.988-51", contact: "Filipe Augusto Spadao Antunes - fi_augusto@hotmail.com - (15) 99646-0536", service: "Colaborador", address: "Jardim do Paço - Sorocaba - SP", latitude: -23.4723775, longitude: -47.4208164, radius: 300, status: "Ativo" },
        { id: 582, name: "Antônio Carlos Cardoso dos Santos Junior", type: "F", document: "011.525.102-23", contact: "Central Atalaia - centralatalaia@gmail.com - (65) 99962-9297", service: "Colaborador", address: "Angelim - Paragominas - PA", latitude: -2.9917283, longitude: -47.362978, radius: 300, status: "Ativo" },
        { id: 583, name: "Cris Tavares Wlter", type: "F", document: "039.816.189-55", contact: "RCB Vistorias - rcbvistorias@gmail.com - (43) 99197-5031 / (44) 99860-5219", service: "Colaborador", address: "Jardim Bôtanico - Campo Mourão - PR", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 584, name: "Ricardo Alberto de Lima", type: "F", document: "137.052.278-90", contact: "RCB VISTORIAS - rcbvistorias@gmail.com - (43) 99197-5031 / (44) 99860-5219", service: "Colaborador", address: "Cidade Morena - Campo Grande  - MS", latitude: -20.457742, longitude: -54.6356534, radius: 300, status: "Ativo" },
        { id: 585, name: "Wagner Santiago de Oliveira", type: "F", document: "000.028.151-41", contact: "RCB VISTORIAS - rcbvistorias@gmail.com - (43) 99197-5031 / (44) 99860-5219", service: "Colaborador", address: "Setor Jacutinga - Jataí - GO", latitude: -17.8712958, longitude: -51.6969881, radius: 300, status: "Ativo" },
        { id: 586, name: "Renan Matia Ribeiro", type: "F", document: "031.061.211-06", contact: "RCB VISTORIAS - cbvistorias@gmail.com - (43) 99197-5031 / (44) 99860-5219", service: "Colaborador", address: "Vila Hilda - Dourados - MS", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 587, name: "Daniel Soares da Silva Brito ", type: "F", document: "067.382.591-40", contact: "RCB VISTORIAS - rcbvistorias@gmail.com - (43) 99197-5031 / (44) 99860-5219", service: "Colaborador", address: "Laranjeiras  - Cassilândia  - MS", latitude: -19.1174079, longitude: -51.7164845, radius: 300, status: "Ativo" },
        { id: 588, name: "Luiz Fernando Amorim", type: "F", document: "024.669.251-09", contact: "RCB VISTORIAS - rcbvistorias@gmail.com - (43) (43) 99197-5031 / (44) 99860-5219", service: "Colaborador", address: "Centro - Itaquirai - MS", latitude: -23.4744338, longitude: -54.1756066, radius: 300, status: "Ativo" },
        { id: 589, name: "Fabricio Laranjo Amadeu", type: "F", document: "340.159.878-37", contact: "RCB VOSTORIAS - rcbvistorias@gmail.com - (43) 99197-5031 / (44) 99860-5219", service: "Colaborador", address: "Centro - Santa Fé do Sul - SP", latitude: -20.2103326, longitude: -50.9261104, radius: 300, status: "Ativo" },
        { id: 590, name: "ARGUS COMISSARIA DE AVARIAS LTDA", type: "J", document: "62.245.887/0001-35", contact: "Leidiane Martins Marques - vistoriador@arguscomissaria.com - (64) 99999-6549 / (64) 99279-1645", service: "Colaborador", address: "Jardim Bandeirantes - Itumbiara  - GO", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 591, name: "Matheus Brasileiro Sousa", type: "J", document: "62.924.834/0001-40", contact: "Matheus Brasileiro Sousa - msbrasileiro.vis@gmail.com - (94) 99279-2351 / (94) 99903-3701 / (94) 999692286", service: "Colaborador", address: "Industrial - Jacundá - PA", latitude: -4.4301246, longitude: -49.1065367, radius: 300, status: "Ativo" },
        { id: 592, name: "RG EMPREENDIMENTOS LTDA", type: "J", document: "11.967.432/0001-92", contact: "Roni Martins Luz - ronimartinsluz@gmail.com - (89) 98124-6546", service: "Colaborador", address: "São Pedro - Bom Jesus - PI", latitude: -9.0757685, longitude: -44.3636787, radius: 300, status: "Ativo" },
        { id: 593, name: "Rafael dias Batista", type: "F", document: "072.893.509-01", contact: "Rafael dias Batista - inspecoessudoestepr@outlook.com - (46) 99908-0653 / (46) 999241635", service: "Colaborador", address: "NSA Salete - Dois Vizinhos - PR", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 594, name: "Rafael Vitor Rocha Mendes", type: "J", document: "41.790.881/0001-79", contact: "Rafael Vitor Rocha Mendes - rafaelvistorias0@gmail.com - (75) 99978-2462", service: "Colaborador", address: "Centro - Iaçu - BA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 595, name: "M E L REPRESENTACOES COMERCIAIS LTDA", type: "J", document: "08.573.840/0001-55", contact: "Leandro Tavares de Oliveira - ltoliveira36@gmail.com - (24) 99969-7777 / (24) 99258-3223", service: "Colaborador", address: "Sessenta - Volta Redonda - RJ", latitude: -22.5255467, longitude: -44.0947689, radius: 300, status: "Ativo" },
        { id: 596, name: "Leandro Fontanive Farias", type: "F", document: "954.960.410-15", contact: "Vinicius Gaspar - vistoria@volarereguladora.com.br - (51) 99767-6717", service: "Colaborador", address: "Itapiruba - Imbituba - SC", latitude: -28.3320538, longitude: -48.711511, radius: 300, status: "Ativo" },
        { id: 597, name: "Vitor Eduardo da Silva Furtado", type: "J", document: "58.075.526/0001-10", contact: "Vitor Eduardo da Silva Furtado - v.furtado@outlook.com - (47) 98456-3881", service: "Colaborador", address: "Rocio Grande  - São Francisco do Sul  - SC", latitude: -26.2756862, longitude: -48.6429954, radius: 300, status: "Ativo" },
        { id: 598, name: "Alisson Oliveira dos Santos", type: "J", document: "45.532.557/0001-01", contact: "Alisson Oliveira dos Santos - oliveiraalison171@gmail.com - (14) 99168-9269", service: "Colaborador", address: "Vereador Eduardo Andrade Reis - Marília  - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 599, name: "Altevir de Assis", type: "F", document: "096.089.408-00", contact: "RCB Vistorias - rcbvistorias@gmail.com - (11) 99186-3412", service: "Colaborador", address: "Campo Realengo - Jarinu - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 600, name: "Samuel Proença Mathias", type: "J", document: "62.742.157/0001-40", contact: "Samuel Proença Mathias - samuelprmathias@gmail.com - (15) 99754-1327 / (15) 997702003", service: "Colaborador", address: "Vila Haro - Sorocaba - SP", latitude: -23.5008383, longitude: -47.4337095, radius: 300, status: "Ativo" },
        { id: 601, name: "Gustavo Paulino Pedro", type: "F", document: "231.045.958-52", contact: "Gustavo - gustavo.paulino@serraecompany.com.br - (11) 91866-1427", service: "Colaborador", address: "Fazenda Aricanduva - São Paulo - SP", latitude: 0, longitude: 0, radius: 300, status: "Ativo" },
        { id: 602, name: "LEANDRO BATISTA CORREA", type: "F", document: "100.234.867-67", contact: "Leandro Bat. Correia - leandrobc.correa@gmail.com - (24) 99205-6532", service: "Colaborador", address: "Vila Maria - Barra Mansa - RJ", latitude: -22.5138164, longitude: -44.1985119, radius: 300, status: "Ativo" },
        { id: 603, name: "Marcelo Reis de Oliveira", type: "F", document: "293.711.978-62", contact: "Marcelo Reis - natual.marcelo@gmail.com - (75) 99273-2195", service: "Colaborador", address: "Centro - Tucano - BA", latitude: -12.7004543, longitude: -38.3297034, radius: 300, status: "Ativo" },
        { id: 604, name: "Josué Campos Assunção", type: "F", document: "961.416.115-91", contact: "Josué Assunção - josuejegje75@gmail.com - (75) 98126-2521", service: "Colaborador", address: "Centro - Itatim - BA", latitude: 0, longitude: 0, radius: 300, status: "Ativo" }
      ];
      setAllProviders(seedData);
      localStorage.setItem("geoservice_providers", JSON.stringify(seedData));
      addLog('Dados iniciais carregados com sucesso.', 'success');
    }
  }, []);

  return (
    <div className="flex flex-col h-screen bg-stone-50 font-sans text-stone-900">
      {/* 
        HEADER / BARRA DE BUSCA
        - bg-white: Cor de fundo do cabeçalho
        - border-stone-200: Cor da linha de divisão
      */}
      <header className="bg-white border-b border-stone-200 p-4 shadow-sm z-50">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
          
          {/* LOGO E NOME DA APLICAÇÃO */}
          <div className="flex items-center gap-2">
            {/* Ícone do Logo - Mude bg-emerald-600 para trocar a cor do quadrado */}
            <div className="bg-emerald-600 p-2 rounded-lg text-white">
              <Navigation size={24} />
            </div>
            {/* Texto do Logo - Mude text-emerald-600 para trocar a cor da segunda palavra */}
            <h1 className="text-xl font-bold tracking-tight text-stone-800">
              Serra <span className="text-emerald-600">Colaboradores</span>
            </h1>
            <div className="flex items-center gap-1">
              {isElectron && (
                <span className="bg-stone-200 text-stone-600 text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider">
                  Desktop
                </span>
              )}
              <button 
                onClick={() => setShowLogs(!showLogs)}
                className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider transition-colors ${showLogs ? 'bg-emerald-600 text-white' : 'bg-stone-200 text-stone-600 hover:bg-stone-300'}`}
              >
                Logs
              </button>
              <button 
                onClick={() => setIsTableOpen(true)}
                className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider bg-stone-800 text-white hover:bg-black transition-colors"
              >
                Tabela Geral
              </button>
              <button 
                onClick={exportToCsv}
                className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider bg-emerald-100 text-emerald-700 hover:bg-emerald-200 transition-colors flex items-center gap-1"
              >
                <FileSpreadsheet size={10} /> Exportar CSV
              </button>
            </div>
            {/* DICA: Para adicionar uma imagem de logo, use: <img src="/logo.png" className="h-8" alt="Logo" /> */}
          </div>

          <div className="flex flex-1 max-w-2xl gap-2">
            <form onSubmit={handleSearch} className="relative flex-1">
              {/* Campo de Busca - bg-stone-100 é o fundo cinza claro */}
              <input
                type="text"
                placeholder="Ex: São Paulo, SP ou Rua Augusta, 500"
                className="w-full pl-10 pr-4 py-2 bg-stone-100 border border-stone-200 rounded-full focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={18} />
              
              {/* Botão de Busca - bg-emerald-600 é a cor verde */}
              <button 
                type="submit" 
                disabled={loading}
                className="absolute right-1 top-1/2 -translate-y-1/2 bg-emerald-600 text-white px-4 py-1 rounded-full text-sm font-medium hover:bg-emerald-700 disabled:opacity-50 transition-colors"
              >
                {loading ? <Loader2 className="animate-spin" size={16} /> : "Buscar"}
              </button>
            </form>

            <div className="flex gap-2">
              <input 
                type="file" 
                ref={fileInputRef} 
                onChange={handleFileUpload} 
                accept=".xlsx,.xls,.json" 
                className="hidden" 
              />
              {/* Botão de Download Modelo */}
              <button
                onClick={downloadTemplate}
                title="Baixar Modelo de Tabela (Excel)"
                className="flex items-center justify-center bg-stone-100 text-stone-600 w-10 h-10 rounded-full hover:bg-stone-200 transition-colors shrink-0"
              >
                <FileSpreadsheet size={18} />
              </button>

              {/* Botão de Importar */}
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={isImporting}
                title="Importar Excel ou JSON"
                className="flex items-center justify-center bg-stone-100 text-stone-600 w-10 h-10 rounded-full hover:bg-stone-200 transition-colors shrink-0"
              >
                {isImporting ? <Loader2 className="animate-spin" size={18} /> : <Upload size={18} />}
              </button>

              {/* Botão de Cadastrar - bg-stone-800 é a cor preta/cinza escuro */}
              <button
                onClick={() => {
                  setEditingProviderId(null);
                  setNewProvider({ 
                    name: "", 
                    type: "F", 
                    document: "",
                    contact: "", 
                    service: "", 
                    address: "", 
                    latitude: 0, 
                    longitude: 0, 
                    radius: 10, 
                    status: "Ativo" 
                  });
                  setIsModalOpen(true);
                }}
                className="flex items-center gap-2 bg-stone-800 text-white px-4 py-2 rounded-full text-sm font-medium hover:bg-stone-900 transition-colors shrink-0"
              >
                <Plus size={18} />
                <span className="hidden sm:inline">Cadastrar</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col md:flex-row overflow-hidden">
        {/* Sidebar */}
        <aside className="w-full md:w-80 lg:w-96 bg-white border-r border-stone-200 overflow-hidden flex flex-col">
          <div className="p-4 border-b border-stone-100 bg-stone-50/50 flex flex-col gap-3">
            <div className="flex justify-between items-center">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-500">
                {showAllInSidebar ? allProviders.length : providers.length} Prestadores
              </h2>
              <button 
                onClick={() => setShowAllInSidebar(!showAllInSidebar)}
                className={`text-[10px] px-2 py-1 rounded border transition-colors font-bold ${showAllInSidebar ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-stone-300 text-stone-500 hover:bg-stone-100'}`}
              >
                {showAllInSidebar ? "VER PRÓXIMOS" : "VER TODOS"}
              </button>
            </div>
            
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-stone-400 uppercase">Ordenar:</span>
              <select 
                value={sortBy || ""} 
                onChange={(e) => setSortBy(e.target.value as any)}
                className="text-[10px] bg-white border border-stone-200 rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-emerald-500"
              >
                <option value="rating-desc">Nota (Maior)</option>
                <option value="rating-asc">Nota (Menor)</option>
                <option value="name">Nome (A-Z)</option>
              </select>
            </div>
          </div>

          {/* Controle de Raio de Pesquisa */}
          <div className="p-4 border-b border-stone-100 bg-white">
            <div className="flex justify-between items-center mb-2">
              <label className="text-xs font-bold text-stone-500 uppercase flex items-center gap-1.5">
                <Navigation size={14} className="text-emerald-600" />
                Raio de Pesquisa
              </label>
              <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                {searchRadius} km
              </span>
            </div>
            <input 
              type="range" 
              min="1" 
              max="1000" 
              step="1"
              value={searchRadius}
              onChange={(e) => {
                const val = parseInt(e.target.value);
                setSearchRadius(val);
                addLog(`Raio de pesquisa alterado para ${val}km.`, "info");
              }}
              className="w-full h-1.5 bg-stone-200 rounded-lg appearance-none cursor-pointer accent-emerald-600"
            />
            <div className="flex justify-between mt-1">
              <span className="text-[10px] text-stone-400 font-medium">1km</span>
              <span className="text-[10px] text-stone-400 font-medium">1000km</span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
              {(showAllInSidebar ? allProviders : providers).length > 0 ? (
                (showAllInSidebar ? allProviders : providers).map((p) => (
                  <div
                    key={p.id}
                    className="p-4 border-b border-stone-100 hover:bg-emerald-50/30 cursor-pointer transition-colors group relative"
                    onClick={() => {
                      setMapCenter([p.latitude, p.longitude]);
                      setZoom(15);
                    }}
                  >
                    {/* CARD DO PRESTADOR NA LISTA */}
                    <div className="flex justify-between items-start mb-1">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <h3 className="font-bold text-stone-800 group-hover:text-emerald-700 transition-colors pr-8">{p.name}</h3>
                          {p.rating !== undefined && (
                            <div className="flex items-center gap-0.5 bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded text-[10px] font-bold border border-amber-100">
                              <Star size={10} fill="currentColor" />
                              {p.rating.toFixed(1)}
                            </div>
                          )}
                        </div>
                        <div className="flex gap-2">
                          <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded w-fit">
                            {p.type === 'J' ? 'PJ' : 'PF'}
                          </span>
                          {p.document && (
                            <span className="text-[10px] font-medium text-stone-500 bg-stone-100 px-1.5 py-0.5 rounded w-fit">
                              {p.document}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        {/* Tag de Raio - bg-emerald-100 é o fundo verde claro */}
                        <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-medium">
                          {p.radius}km raio
                        </span>
                        {/* Tag de Status - bg-blue-100 (Ativo) ou bg-stone-200 (Inativo) */}
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${p.status === 'Ativo' ? 'bg-blue-100 text-blue-700' : 'bg-stone-200 text-stone-600'}`}>
                          {p.status}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 text-sm text-stone-600 mb-1">
                      <FileText size={14} className="text-stone-400" />
                      <span>{p.service}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-stone-500 mb-1">
                      <MapPin size={14} className="text-stone-400" />
                      <span className="truncate">{p.address}</span>
                    </div>
                    {p.contact && (
                      <div className="flex items-start gap-1.5 text-[11px] text-emerald-600 bg-emerald-50/50 p-1.5 rounded-lg border border-emerald-100/50">
                        <Navigation size={12} className="shrink-0 mt-0.5" />
                        <span className="whitespace-pre-wrap line-clamp-2">{p.contact}</span>
                      </div>
                    )}

                    {/* Edit and Delete Buttons */}
                    <div className="absolute top-4 right-2 flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-all">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditModal(p);
                        }}
                        className="p-1.5 text-stone-400 hover:text-emerald-600 hover:bg-white rounded-full shadow-sm border border-stone-100 bg-stone-50"
                        title="Editar"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteProvider(p.id);
                        }}
                        className="p-1.5 text-stone-400 hover:text-red-600 hover:bg-white rounded-full shadow-sm border border-stone-100 bg-stone-50"
                        title="Excluir"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <div className="p-8 text-center text-stone-400">
                  <p>Nenhum prestador encontrado nesta região.</p>
                  <p className="text-sm mt-2">Tente buscar por outra cidade ou endereço.</p>
                </div>
              )}
          </div>

          {/* Log Section */}
          {showLogs && (
            <div className="h-48 border-t border-stone-200 bg-stone-900 text-[10px] font-mono p-2 overflow-y-auto flex flex-col-reverse">
              {logs.map((log) => (
                <div key={log.id} className="mb-1 border-b border-stone-800 pb-1">
                  <span className="text-stone-500 mr-2">[{log.timestamp}]</span>
                  <span className={
                    log.type === 'success' ? 'text-emerald-400' :
                    log.type === 'error' ? 'text-red-400' :
                    log.type === 'warning' ? 'text-amber-400' :
                    'text-stone-300'
                  }>
                    {log.message}
                  </span>
                </div>
              ))}
              <div className="flex justify-between items-center mb-2 border-b border-stone-700 pb-1">
                <span className="text-stone-400 font-bold uppercase">Console de Operações</span>
                <button onClick={() => setLogs([])} className="text-stone-500 hover:text-white">Limpar</button>
              </div>
            </div>
          )}

          {error && (
            <div className="p-4 m-4 bg-red-50 text-red-600 rounded-lg text-sm border border-red-100">
              {error}
            </div>
          )}
        </aside>

        {/* Map Container */}
        <div className="flex-1 relative z-0">
          <MapContainer 
            center={mapCenter} 
            zoom={zoom} 
            style={{ height: "100%", width: "100%" }}
            zoomControl={false}
          >
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            
            {/* PERÍMETRO DE PESQUISA DINÂMICO */}
            <Circle
              center={mapCenter}
              radius={searchRadius * 1000} // Converte km para metros
              pathOptions={{
                fill: true,
                fillColor: "#10b981", // Emerald 500
                fillOpacity: 0.15,
                color: "#059669",     // Emerald 600
                weight: 2,
                dashArray: "5, 10",   // Linha tracejada
                opacity: 0.5,
              }}
            />
            
            <ChangeView center={mapCenter} zoom={zoom} />
            <MapEvents 
              onMove={(lat, lng) => setMapCenter([lat, lng])} 
              onZoom={(z) => setZoom(z)}
            />
            <FitBounds trigger={fitTrigger} providers={allProviders} />
            
            {(showAllInSidebar 
              ? allProviders.filter(p => p.status === 'Ativo' && p.latitude !== 0 && !isNaN(p.latitude)) 
              : providers
            ).map((p) => (
              <React.Fragment key={p.id}>
                <Marker position={[p.latitude, p.longitude]}>
                  <Popup>
                    <div className="p-1 min-w-[150px]">
                      <div className="flex justify-between items-center mb-1">
                        <h4 className="font-bold text-stone-800">{p.name}</h4>
                        <div className="flex gap-1 items-center">
                          {p.rating !== undefined && (
                            <div className="flex items-center gap-0.5 bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded text-[10px] font-bold border border-amber-100 mr-1">
                              <Star size={10} fill="currentColor" />
                              {p.rating.toFixed(1)}
                            </div>
                          )}
                          <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded">
                            {p.type === 'J' ? 'PJ' : 'PF'}
                          </span>
                        </div>
                      </div>
                      {p.document && (
                        <p className="text-[10px] text-stone-500 mb-1 font-mono">{p.document}</p>
                      )}
                      <p className="text-xs text-stone-600 flex items-center gap-1">
                        <FileText size={12} /> {p.service}
                      </p>
                      {p.contact && (
                        <p className="text-xs text-stone-600 mt-1 flex items-start gap-1">
                          <Navigation size={12} className="shrink-0 mt-0.5" /> 
                          <span className="whitespace-pre-wrap">{p.contact}</span>
                        </p>
                      )}
                      <p className="text-xs text-stone-400 mt-1 flex items-start gap-1">
                        <MapPin size={12} className="shrink-0 mt-0.5" /> {p.address}
                      </p>
                      <button 
                        onClick={() => openEditModal(p)}
                        className="mt-2 w-full text-[10px] text-emerald-600 font-bold uppercase tracking-wider hover:underline"
                      >
                        Editar Cadastro
                      </button>
                    </div>
                  </Popup>
                </Marker>
              </React.Fragment>
            ))}
          </MapContainer>

          {/* Map Controls Floating */}
          <div className="absolute top-4 right-4 flex flex-col gap-2 z-[1000]">
            <button 
              onClick={() => setZoom(z => Math.min(z + 1, 18))}
              className="bg-white w-10 h-10 rounded-lg shadow-md border border-stone-200 flex items-center justify-center text-stone-600 hover:bg-stone-50 font-bold text-xl"
            >
              +
            </button>
            <button 
              onClick={() => setZoom(z => Math.max(z - 1, 3))}
              className="bg-white w-10 h-10 rounded-lg shadow-md border border-stone-200 flex items-center justify-center text-stone-600 hover:bg-stone-50 font-bold text-xl"
            >
              -
            </button>
            <button 
              onClick={() => {
                setShowAllInSidebar(true);
                setFitTrigger(prev => prev + 1);
                addLog("Ajustando mapa para mostrar todos os colaboradores.", "info");
              }}
              className="bg-white w-10 h-10 rounded-lg shadow-md border border-stone-200 flex items-center justify-center text-stone-600 hover:bg-stone-50"
              title="Ver todos no mapa"
            >
              <Maximize size={20} />
            </button>
          </div>
        </div>
      </main>

      {/* Registration/Edit Modal */}
        {isModalOpen && (
          <div className="fixed inset-0 z-[1001] flex items-center justify-center p-4">
            <div 
              onClick={() => setIsModalOpen(false)}
              className="absolute inset-0 bg-stone-900/60 backdrop-blur-sm"
            />
            <div
              className="relative bg-white w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-stone-100 flex justify-between items-center bg-stone-50">
                <h2 className="text-xl font-bold text-stone-800">
                  {editingProviderId ? "Editar Colaborador" : "Novo Colaborador"}
                </h2>
                <button onClick={() => setIsModalOpen(false)} className="text-stone-400 hover:text-stone-600 transition-colors">
                  <X size={24} />
                </button>
              </div>

              <form onSubmit={handleRegister} className="p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-500 uppercase">Nome</label>
                    <input
                      required
                      type="text"
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                      value={newProvider.name}
                      onChange={(e) => setNewProvider({ ...newProvider, name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-500 uppercase">Tipo</label>
                    <select
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                      value={newProvider.type}
                      onChange={(e) => setNewProvider({ ...newProvider, type: e.target.value })}
                    >
                      <option value="F">Pessoa Física (F)</option>
                      <option value="J">Pessoa Jurídica (J)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-500 uppercase">CPF/CNPJ</label>
                    <input
                      type="text"
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                      value={newProvider.document}
                      onChange={(e) => setNewProvider({ ...newProvider, document: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-500 uppercase">Descrição</label>
                    <input
                      required
                      type="text"
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                      value={newProvider.service}
                      onChange={(e) => setNewProvider({ ...newProvider, service: e.target.value })}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-stone-500 uppercase">Contato</label>
                  <textarea
                    rows={3}
                    placeholder="Ex: Nome - email@exemplo.com - (00) 0000-0000"
                    className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:outline-none resize-none"
                    value={newProvider.contact}
                    onChange={(e) => setNewProvider({ ...newProvider, contact: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-500 uppercase">Status</label>
                    <select
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                      value={newProvider.status}
                      onChange={(e) => setNewProvider({ ...newProvider, status: e.target.value })}
                    >
                      <option value="Ativo">Ativo</option>
                      <option value="Inativo">Inativo</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-500 uppercase">Nota (0 a 5)</label>
                    <input
                      type="number"
                      min="0"
                      max="5"
                      step="0.1"
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                      value={newProvider.rating}
                      onChange={(e) => setNewProvider({ ...newProvider, rating: parseFloat(e.target.value) })}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-stone-500 uppercase">Endereço</label>
                  <input
                    required
                    type="text"
                    placeholder="Rua, Número, Cidade, Estado"
                    className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    value={newProvider.address}
                    onChange={(e) => setNewProvider({ ...newProvider, address: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-500 uppercase">Latitude</label>
                    <input
                      required
                      type="number"
                      step="any"
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                      value={newProvider.latitude}
                      onChange={(e) => setNewProvider({ ...newProvider, latitude: parseFloat(e.target.value) })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-500 uppercase">Longitude</label>
                    <input
                      required
                      type="number"
                      step="any"
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                      value={newProvider.longitude}
                      onChange={(e) => setNewProvider({ ...newProvider, longitude: parseFloat(e.target.value) })}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-500 uppercase">Raio (km)</label>
                    <input
                      required
                      type="number"
                      min="1"
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                      value={newProvider.radius}
                      onChange={(e) => setNewProvider({ ...newProvider, radius: parseInt(e.target.value) })}
                    />
                  </div>
                </div>

                <div className="pt-4">
                  {/* Botão de Salvar no Modal - bg-emerald-600 */}
                  <button
                    type="submit"
                    disabled={isRegistering}
                    className="w-full bg-emerald-600 text-white py-3 rounded-xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-200 disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isRegistering ? (
                      <>
                        <Loader2 className="animate-spin" size={20} />
                        Processando...
                      </>
                    ) : (
                      editingProviderId ? "Atualizar Cadastro" : "Salvar Colaborador"
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

      {/* Global Table Modal */}
      {isTableOpen && (
        <div className="fixed inset-0 z-[1002] flex items-center justify-center p-4">
          <div 
            onClick={() => setIsTableOpen(false)}
            className="absolute inset-0 bg-stone-900/80 backdrop-blur-md"
          />
          <div className="relative bg-white w-full max-w-6xl h-[85vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
            <div className="p-6 border-b border-stone-100 flex justify-between items-center bg-stone-50">
              <div className="flex-1">
                <h2 className="text-2xl font-bold text-stone-800">Tabela Geral de Prestadores</h2>
                <div className="flex items-center gap-4 mt-2">
                  <p className="text-sm text-stone-500">Total de {allProviders.length} registros.</p>
                  <div className="relative flex-1 max-w-md">
                    <input 
                      type="text"
                      placeholder="Filtrar por nome, serviço ou endereço..."
                      className="w-full pl-9 pr-4 py-1.5 bg-white border border-stone-200 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                      value={tableSearch}
                      onChange={(e) => setTableSearch(e.target.value)}
                    />
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={14} />
                  </div>
                  <button
                    onClick={retryAllFailedGeocoding}
                    disabled={isRetryingAll}
                    className="flex items-center gap-2 bg-amber-600 text-white px-4 py-1.5 rounded-lg text-xs font-bold hover:bg-amber-700 disabled:opacity-50 transition-colors"
                  >
                    {isRetryingAll ? <Loader2 className="animate-spin" size={14} /> : <Navigation size={14} />}
                    {isRetryingAll ? "Localizando..." : `Localizar Pendentes (${allProviders.filter(p => !p.latitude || isNaN(p.latitude) || p.latitude === 0).length})`}
                  </button>
                </div>
              </div>
              <button onClick={() => setIsTableOpen(false)} className="text-stone-400 hover:text-stone-600 transition-colors ml-4">
                <X size={32} />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-6">
              {isRetryingAll && (
                <div className="mb-6 p-4 bg-amber-50 border border-amber-200 rounded-xl flex flex-col gap-3 animate-pulse">
                  <div className="flex justify-between items-center">
                    <div className="flex items-center gap-2 text-amber-800 font-bold">
                      <Loader2 className="animate-spin" size={18} />
                      Processando Localizações...
                    </div>
                    <span className="text-amber-700 font-mono text-sm">
                      {retryProgress.current} de {retryProgress.total} ({Math.round((retryProgress.current / retryProgress.total) * 100)}%)
                    </span>
                  </div>
                  <div className="w-full bg-amber-200 rounded-full h-2.5">
                    <div 
                      className="bg-amber-600 h-2.5 rounded-full transition-all duration-500" 
                      style={{ width: `${(retryProgress.current / retryProgress.total) * 100}%` }}
                    ></div>
                  </div>
                  <p className="text-xs text-amber-600 italic">
                    Por favor, mantenha esta janela aberta. Estamos respeitando o limite de velocidade do servidor de mapas.
                  </p>
                </div>
              )}
              
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-white z-10">
                  <tr className="border-b-2 border-stone-200">
                    <th 
                      className="py-3 px-4 text-xs font-bold text-stone-500 uppercase cursor-pointer hover:text-emerald-600 transition-colors"
                      onClick={() => setSortBy(sortBy === 'name' ? null : 'name')}
                    >
                      <div className="flex items-center gap-1">
                        Nome
                        {sortBy === 'name' && <ArrowUpDown size={12} />}
                      </div>
                    </th>
                    <th 
                      className="py-3 px-4 text-xs font-bold text-stone-500 uppercase cursor-pointer hover:text-emerald-600 transition-colors"
                      onClick={() => setSortBy(sortBy === 'rating-desc' ? 'rating-asc' : 'rating-desc')}
                    >
                      <div className="flex items-center gap-1">
                        Nota
                        {(sortBy === 'rating-desc' || sortBy === 'rating-asc') && <ArrowUpDown size={12} />}
                      </div>
                    </th>
                    <th className="py-3 px-4 text-xs font-bold text-stone-500 uppercase">Serviço</th>
                    <th className="py-3 px-4 text-xs font-bold text-stone-500 uppercase">Endereço</th>
                    <th className="py-3 px-4 text-xs font-bold text-stone-500 uppercase">Raio</th>
                    <th className="py-3 px-4 text-xs font-bold text-stone-500 uppercase">Status</th>
                    <th className="py-3 px-4 text-xs font-bold text-stone-500 uppercase text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {allProviders.filter(p => 
                    p.name.toLowerCase().includes(tableSearch.toLowerCase()) ||
                    p.service.toLowerCase().includes(tableSearch.toLowerCase()) ||
                    p.address.toLowerCase().includes(tableSearch.toLowerCase())
                  ).length > 0 ? (
                    allProviders
                      .filter(p => 
                        p.name.toLowerCase().includes(tableSearch.toLowerCase()) ||
                        p.service.toLowerCase().includes(tableSearch.toLowerCase()) ||
                        p.address.toLowerCase().includes(tableSearch.toLowerCase())
                      )
                      .sort((a, b) => {
                        if (sortBy === 'rating-desc') return (b.rating || 0) - (a.rating || 0);
                        if (sortBy === 'rating-asc') return (a.rating || 0) - (b.rating || 0);
                        if (sortBy === 'name') return a.name.localeCompare(b.name);
                        return 0;
                      })
                      .map((p) => (
                      <tr key={p.id} className={`border-b border-stone-100 hover:bg-stone-50 transition-colors group ${(!p.latitude || isNaN(p.latitude) || p.latitude === 0) ? 'bg-red-50/50' : ''}`}>
                        <td className="py-3 px-4">
                          <div className="font-bold text-stone-800 flex items-center gap-2">
                            {p.name}
                            {(!p.latitude || isNaN(p.latitude) || p.latitude === 0) && (
                              <span title="Sem localização (Erro na geocodificação)" className="text-red-500"><AlertCircle size={14} /></span>
                            )}
                          </div>
                          <div className="text-[10px] text-stone-400">{p.type === 'J' ? 'PJ' : 'PF'} • {p.document || 'Sem documento'}</div>
                        </td>
                        <td className="py-3 px-4">
                          {p.rating !== undefined ? (
                            <div className="flex items-center gap-1 text-amber-600 font-bold text-sm">
                              <Star size={14} fill="currentColor" />
                              {p.rating.toFixed(1)}
                            </div>
                          ) : (
                            <span className="text-stone-300 text-xs">-</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-sm text-stone-600">{p.service}</td>
                        <td className="py-3 px-4 text-xs text-stone-500 max-w-xs truncate">{p.address}</td>
                        <td className="py-3 px-4 text-sm font-medium">{p.radius}km</td>
                        <td className="py-3 px-4">
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${p.status === 'Ativo' ? 'bg-blue-100 text-blue-700' : 'bg-stone-200 text-stone-600'}`}>
                            {p.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                            {(!p.latitude || isNaN(p.latitude) || p.latitude === 0) && (
                              <button 
                                onClick={() => retryGeocoding(p)}
                                className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg"
                                title="Tentar Localizar Novamente"
                              >
                                <Navigation size={16} />
                              </button>
                            )}
                            <button 
                              onClick={() => {
                                if (!p.latitude || isNaN(p.latitude) || p.latitude === 0) {
                                  alert("Este prestador não possui coordenadas válidas. Tente localizar primeiro.");
                                  return;
                                }
                                setMapCenter([p.latitude, p.longitude]);
                                setZoom(15);
                                setIsTableOpen(false);
                              }}
                              className={`p-1.5 rounded-lg ${(!p.latitude || isNaN(p.latitude) || p.latitude === 0) ? 'text-stone-300 cursor-not-allowed' : 'text-emerald-600 hover:bg-emerald-50'}`}
                              title="Ver no Mapa"
                            >
                              <MapPin size={16} />
                            </button>
                            <button 
                              onClick={() => openEditModal(p)}
                              className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg"
                              title="Editar"
                            >
                              <Pencil size={16} />
                            </button>
                            <button 
                              onClick={() => deleteProvider(p.id)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                              title="Excluir"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-20 text-center text-stone-400">
                        Nenhum prestador encontrado com este filtro.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            
            <div className="p-6 bg-stone-50 border-t border-stone-100 flex justify-between items-center">
              <div className="flex gap-4 items-center">
                <button 
                  onClick={clearDatabase}
                  className="text-xs text-red-600 font-bold hover:underline flex items-center gap-1"
                >
                  <X size={14} /> Limpar Banco de Dados
                </button>
                <div className="text-xs text-stone-500">
                  Registros em <span className="text-red-600 font-bold">vermelho</span> falharam na localização.
                </div>
              </div>
              <button 
                onClick={() => setIsTableOpen(false)}
                className="bg-stone-800 text-white px-6 py-2 rounded-xl font-bold hover:bg-black transition-colors"
              >
                Fechar Tabela
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal de Confirmação de Exclusão */}
      {confirmDeleteId !== null && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[2000] p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 animate-in fade-in zoom-in duration-200">
            <div className="flex items-center gap-3 text-red-600 mb-4">
              <div className="bg-red-50 p-2 rounded-full">
                <AlertCircle size={24} />
              </div>
              <h3 className="text-lg font-bold">Confirmar Exclusão</h3>
            </div>
            <p className="text-stone-600 mb-6">
              Tem certeza que deseja excluir este colaborador? Esta ação não pode ser desfeita.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmDeleteId(null)}
                className="flex-1 px-4 py-2 rounded-xl border border-stone-200 font-bold text-stone-600 hover:bg-stone-50 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={confirmDelete}
                className="flex-1 px-4 py-2 rounded-xl bg-red-600 text-white font-bold hover:bg-red-700 transition-colors"
              >
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
