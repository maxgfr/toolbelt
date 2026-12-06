# Cryptography

New TBEN containers are v2 and use PQBox XChaCha20-Poly1305 with PQBox-owned
nonces. The versioned header (including KDF parameters and salt) is
authenticated in a domain-separated context. Argon2id is the default KDF;
explicit PBKDF2 selections remain possible for the tool's interoperability
purpose. Historical v1 AES-GCM files remain readable, never newly written.
The password-hashing tool uses PQBox for default Argon2id PHC hashes and
preserves other requested algorithm/format choices for interoperability.
User-selected encoding, checksum and protocol tools are not app-owned
secret storage. Sensitive plaintext/password fields remain in memory.
