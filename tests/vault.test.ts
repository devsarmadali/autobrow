import { describe, it, expect } from 'vitest';
import { VaultEngine } from '../src/utils/automation-modules/vault';

describe('Encrypted Credential Vault', () => {
  it('encrypts and decrypts secret string using AES-GCM without data loss', async () => {
    const secretKey = 'test_token_api';
    const secretValue = 'ghp_super_secret_bearer_token_12345';
    const masterPass = 'user_custom_passphrase';

    await VaultEngine.setSecret(secretKey, secretValue, masterPass, 'GitHub Token');

    // Decrypt with correct master password
    const decrypted = await VaultEngine.getSecret(secretKey, masterPass);
    expect(decrypted).toBe(secretValue);

    // Decrypt with wrong master password should fail safely
    const wrongDecrypt = await VaultEngine.getSecret(secretKey, 'incorrect_passphrase');
    expect(wrongDecrypt).toBeNull();
  }, 15000);

  it('lists stored secret keys without exposing plaintext values', async () => {
    await VaultEngine.setSecret('portal_pwd', 'mySecret123', 'pass');
    const keys = await VaultEngine.listKeys();
    expect(keys).toContain('portal_pwd');

    const records = await VaultEngine.getAllRecords();
    const record = records.find((r) => r.key === 'portal_pwd')!;
    expect(record.ciphertext).toBeDefined();
    expect(record.ciphertext).not.toBe('mySecret123'); // Confirms encrypted
  });
});
