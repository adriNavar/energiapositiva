import { doc, setDoc, onSnapshot } from 'firebase/firestore';
import { db, initAnonymousAuth } from '../firebase';
import { DEFAULT_PRODUCT_CATEGORIES, DEMO_PRODUCTS, DEMO_RECIPES, DEMO_TRANSACTIONS, DEMO_DEBTS } from '../data/initialData';

const COLLECTION_NAME = 'empresa';
const DOCUMENT_ID = 'energia_plus';

const docRef = doc(db, COLLECTION_NAME, DOCUMENT_ID);

// Limpiar valores undefined para evitar errores de Firestore
function sanitize(obj) {
  if (obj === undefined) return null;
  return JSON.parse(JSON.stringify(obj));
}

let syncListeners = new Set();
let currentStatus = navigator.onLine ? 'synced' : 'offline';
let hasSyncedFromCloud = false;

function setStatus(status) {
  currentStatus = status;
  syncListeners.forEach(listener => {
    try {
      listener(status);
    } catch (e) {
      console.error(e);
    }
  });
}

// Guardar un campo específico en Firestore
export async function saveFieldToCloud(field, value) {
  // Protección extra: nunca pisar la nube con un array vacío antes de haber sincronizado al menos una vez
  if (!hasSyncedFromCloud && Array.isArray(value) && value.length === 0) {
    console.warn(`Bloqueada escritura vacía en "${field}" antes de sincronizar desde Firebase.`);
    return;
  }

  if (!navigator.onLine) {
    setStatus('offline');
  } else {
    setStatus('syncing');
  }

  try {
    await initAnonymousAuth();
    const cleanValue = sanitize(value);
    await setDoc(docRef, {
      [field]: cleanValue,
      lastUpdated: new Date().toISOString()
    }, { merge: true });
    setStatus('synced');
  } catch (error) {
    console.error(`Error guardando ${field} en Firebase:`, error);
    setStatus('offline');
  }
}

// Guardar todo el estado en Firestore (solo restauración explícita de backup)
export async function saveAllToCloud(allData) {
  setStatus('syncing');
  try {
    await initAnonymousAuth();
    const cleanData = sanitize({
      products: allData.products || [],
      transactions: allData.transactions || [],
      debts: allData.debts || [],
      recipes: allData.recipes || [],
      categories: allData.categories || DEFAULT_PRODUCT_CATEGORIES,
      preparations: allData.preparations || [],
      lastUpdated: new Date().toISOString()
    });

    await setDoc(docRef, cleanData, { merge: true });
    setStatus('synced');
  } catch (error) {
    console.error('Error guardando todo en Firebase:', error);
    setStatus('offline');
  }
}

// Vaciar datos en la nube (bloqueado por seguridad para evitar pérdidas accidentales)
export async function clearCloudData() {
  console.warn('clearCloudData bloqueado por seguridad para proteger los datos en producción.');
}

// Cargar catálogo de ejemplo en la nube
export async function loadDemoCloudData() {
  setStatus('syncing');
  try {
    await initAnonymousAuth();
    await setDoc(docRef, {
      products: DEMO_PRODUCTS,
      transactions: DEMO_TRANSACTIONS,
      recipes: DEMO_RECIPES,
      debts: DEMO_DEBTS,
      categories: DEFAULT_PRODUCT_CATEGORIES,
      preparations: [],
      lastUpdated: new Date().toISOString()
    });
    setStatus('synced');
  } catch (error) {
    console.error('Error cargando demo en Firebase:', error);
    setStatus('offline');
  }
}

// Escuchar cambios en tiempo real desde Firestore (esperando autenticación y SIN auto-borrar/inicializar jamás)
export function subscribeToCloudData(onDataReceived, onStatusChange) {
  if (onStatusChange) {
    syncListeners.add(onStatusChange);
    onStatusChange(currentStatus);
  }

  let unsubSnapshot = null;
  let isCancelled = false;

  initAnonymousAuth().then(() => {
    if (isCancelled) return;

    unsubSnapshot = onSnapshot(docRef, (snapshot) => {
      if (!snapshot.exists()) {
        // NUNCA sobrescribir ni inicializar en cero automáticamente
        console.warn('Documento empresa/energia_plus no encontrado en Firestore. No se sobrescribirá automáticamente.');
        setStatus('offline');
        return;
      }

      const data = snapshot.data();
      hasSyncedFromCloud = true;
      setStatus('synced');

      onDataReceived({
        products: Array.isArray(data.products) ? data.products : [],
        transactions: Array.isArray(data.transactions) ? data.transactions : [],
        debts: Array.isArray(data.debts) ? data.debts : [],
        recipes: Array.isArray(data.recipes) ? data.recipes : [],
        categories: Array.isArray(data.categories) && data.categories.length > 0 ? data.categories : DEFAULT_PRODUCT_CATEGORIES,
        preparations: Array.isArray(data.preparations) ? data.preparations : []
      });
    }, (error) => {
      console.error('Error en suscripción de Firestore:', error);
      setStatus('offline');
    });
  });

  return () => {
    isCancelled = true;
    if (onStatusChange) {
      syncListeners.delete(onStatusChange);
    }
    if (unsubSnapshot) {
      unsubSnapshot();
    }
  };
}
