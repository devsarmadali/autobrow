import { storage } from '../storage';

const STORAGE_VAULT_KEY = 'autobrow_encrypted_vault';
const DEFAULT_SALT = new Uint8Array([73, 110, 116, 101, 108, 108, 105, 103, 101, 110, 116, 65, 117, 116, 111, 33]);

export interface EncryptedSecretRecord {
  key: string;
  label?: string;
  iv: string; // Base64
  ciphertext: string; // Base64
  updatedAt: number;
}

export class VaultEngine {
  /**
   * Derives a 256-bit AES-GCM CryptoKey from a passphrase using PBKDF2.
   */
  private static async deriveKey(passphrase: string, salt: Uint8Array = DEFAULT_SALT): Promise<CryptoKey> {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(passphrase),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt as BufferSource,
        iterations: 100000,
        hash: 'SHA-256',
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  /**
   * Encrypts and persists a sensitive credential (e.g. portal password, API bearer token).
   */
  static async setSecret(key: string, secretValue: string, masterPass: string = 'autobrow_default_key', label?: string): Promise<void> {
    const enc = new TextEncoder();
    const keyObj = await this.deriveKey(masterPass);

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encryptedBuffer = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      keyObj,
      enc.encode(secretValue)
    );

    const ivBase64 = btoa(String.fromCharCode(...iv));
    const cipherBase64 = btoa(String.fromCharCode(...new Uint8Array(encryptedBuffer)));

    const vault = await this.getAllRecords();
    const existingIndex = vault.findIndex((r) => r.key === key);

    const record: EncryptedSecretRecord = {
      key,
      label: label || key,
      iv: ivBase64,
      ciphertext: cipherBase64,
      updatedAt: Date.now(),
    };

    if (existingIndex >= 0) {
      vault[existingIndex] = record;
    } else {
      vault.push(record);
    }

    await storage.set(STORAGE_VAULT_KEY, vault);
  }

  /**
   * Decrypts and retrieves a sensitive credential.
   */
  static async getSecret(key: string, masterPass: string = 'autobrow_default_key'): Promise<string | null> {
    const vault = await this.getAllRecords();
    const record = vault.find((r) => r.key === key);
    if (!record) return null;

    try {
      const keyObj = await this.deriveKey(masterPass);
      const iv = Uint8Array.from(atob(record.iv), (c) => c.charCodeAt(0));
      const ciphertext = Uint8Array.from(atob(record.ciphertext), (c) => c.charCodeAt(0));

      const decryptedBuffer = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        keyObj,
        ciphertext
      );

      const dec = new TextDecoder();
      return dec.decode(decryptedBuffer);
    } catch (err) {
      console.error('[Autobrow Vault] Decryption failed (invalid key or corrupted data):', err);
      return null;
    }
  }

  static async deleteSecret(key: string): Promise<void> {
    const vault = await this.getAllRecords();
    const filtered = vault.filter((r) => r.key !== key);
    await storage.set(STORAGE_VAULT_KEY, filtered);
  }

  static async getAllRecords(): Promise<EncryptedSecretRecord[]> {
    return storage.get<EncryptedSecretRecord[]>(STORAGE_VAULT_KEY, []);
  }

  static async listKeys(): Promise<string[]> {
    const vault = await this.getAllRecords();
    return vault.map((r) => r.key);
  }
}
