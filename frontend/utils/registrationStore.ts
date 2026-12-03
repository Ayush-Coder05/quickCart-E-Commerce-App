import AsyncStorage from "@react-native-async-storage/async-storage";

export interface PendingRegistration {
  name: string;
  email: string;
  password: string;
  mobile?: string;
}

const STORAGE_KEY = "quickcart_registration";
let memoryRegistration: PendingRegistration | null = null;

export const registrationStore = {
  set(data: PendingRegistration) {
    memoryRegistration = data;
    try {
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(data)).catch(() => {});
    } catch {
      // Ignore storage errors
    }
    if (typeof window !== "undefined" && window.sessionStorage) {
      try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch {
        // Ignore session storage errors
      }
    }
  },
  get(): PendingRegistration | null {
    if (memoryRegistration) return memoryRegistration;
    if (typeof window !== "undefined" && window.sessionStorage) {
      try {
        const raw = sessionStorage.getItem(STORAGE_KEY);
        if (raw) {
          memoryRegistration = JSON.parse(raw);
          return memoryRegistration;
        }
      } catch {
        // Ignore session storage errors
      }
    }
    return null;
  },
  async getAsync(): Promise<PendingRegistration | null> {
    if (memoryRegistration) return memoryRegistration;
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) {
        memoryRegistration = JSON.parse(raw);
        return memoryRegistration;
      }
    } catch {
      // Ignore storage errors
    }
    return this.get();
  },
  clear() {
    memoryRegistration = null;
    try {
      AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
    } catch {
      // Ignore storage errors
    }
    if (typeof window !== "undefined" && window.sessionStorage) {
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore session storage errors
      }
    }
  },
};

