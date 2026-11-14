# FDR Guardian AI — Stage H.4: External Integration Contract Specifications
## SIH 2026 Problem Statement SIH26265 | Release Candidate & Staging Readiness

---

## 1. Executive Summary & Design Governance

**Audit Scope:** Stage H.4 — External Integration Contract Specifications  
**Execution Timestamp:** 2026-11-14T13:10:00+05:30  
**Current Operational Status:**
- Direct Bank Verification: **`UNAVAILABLE`** (`code: "SANDBOX_DISABLED"`)
- ClamAV Malware Scanning: **`NOT_CONFIGURED`** (`code: "SCANNER_UNAVAILABLE"`)
- Digital Signature Validation: **`STRUCTURAL ONLY`** (`code: "STRUCTURAL_INSPECTION"`)

This document formally specifies the architecture, network protocols, data contracts, failure modes, and security controls required to integrate FDR Guardian AI with external institutional banking, antivirus, and cryptographic trust systems.

> [!CAUTION]
> **Contract-Only Specification Directive:**  
> This document specifies future interface contracts. **It does NOT represent that these external systems are currently active, deployed, or verified.** FDR Guardian AI will continue reporting `UNAVAILABLE`, `NOT_CONFIGURED`, and `STRUCTURAL ONLY` until genuine institutional credentials, running daemons, and authorized trust chains are formally commissioned.

---

## 2. Bank Verification Contract — SFMS / Open Banking API Gateway

### 2.1 Current Implementation Status
The existing provider `SandboxBankVerificationProvider` (`src/lib/fdr/bankVerificationProvider.ts`) is strictly quarantined. All verification requests return `outcome: "UNAVAILABLE"` with structured code `SANDBOX_DISABLED`. No fabricated bank ledger responses or synthetic match confirmations are permitted.

### 2.2 Future Production Gateway Architecture
Production bank confirmation requires connectivity with issuing banks via one of two statutory Indian banking channels:
1. **SFMS (Structured Financial Messaging System):** RBI/IDRBT-managed inter-bank messaging network utilized for bank guarantees and fixed deposits.
2. **Institutional Open Banking API Gateways:** Certified API endpoints operated by individual scheduled commercial banks (SBI, PNB, Canara, BoB, HDFC, ICICI, etc.).

```mermaid
sequenceDiagram
    autonumber
    participant App as FDR Guardian AI
    participant Vault as Key Management Vault
    participant Bank as Issuing Bank SFMS / API Gateway
    participant Audit as Immutable Audit Log

    App->>Vault: Retrieve Certified Institutional Client Certificate (mTLS)
    Vault-->>App: X.509 Client Cert & Ephemeral Signing Key
    App->>Bank: POST /v1/fdr/inquiry (Signed Payload, mTLS, Nonce)
    Note over App,Bank: Request contains: fdrNumber, ifsc, amount, depositDate.<br/>Payload signed with SHA256withRSA.
    alt Bank Online & Authorized
        Bank-->>App: 200 OK (Signed Response: CONFIRMED / MISMATCH / NOT_FOUND)
        App->>Audit: Log Bank Response Signature & Correlation ID
        App->>App: Update FDR State (VERIFIED / FLAGGED)
    alt Bank Offline / Timeout
        Bank-->>App: 504 Gateway Timeout / Socket Error
        App->>Audit: Log UNAVAILABLE with Correlation ID
        App->>App: Retain PENDING_VERIFICATION (Graceful Degradation)
    end
```

### 2.3 Interface Specification

#### A. Request Headers
```http
POST /v1/instruments/fdr/verify HTTP/1.1
Host: api.bankgateway.gov.in
Content-Type: application/json; charset=utf-8
X-Institutional-ID: AICTE-CENTRAL-01
X-Correlation-ID: corr_fdr_20261114_9f8e7d6c
X-Idempotency-Key: idem_1793164050980_a33d6d0a
X-Request-Timestamp: 2026-11-14T13:10:00.000Z
X-Signature-Algorithm: SHA256withRSA
X-Payload-Signature: [Base64-encoded digital signature over canonical body]
```

#### B. Request Payload Contract (Non-Operational Placeholder)
```json
{
  "protocolVersion": "1.0.0",
  "inquirySource": "REGULATORY_SCRUTINY_PORTAL",
  "instrumentType": "FIXED_DEPOSIT_RECEIPT",
  "searchCriteria": {
    "fdrNumber": "FDR-2026-EXAMPLE-XXXXX",
    "issuingBankIfsc": "SBIN0000000",
    "depositAmount": 2500000.00,
    "issueDate": "2026-01-15",
    "maturityDate": "2031-01-15",
    "jointHolderClause": "Member Secretary, AICTE"
  },
  "scrutinyMetadata": {
    "officerId": "usr-officer-example",
    "institutionCode": "INST-EXAMPLE-01"
  }
}
```

#### C. Response Payload Contract (Standardized Status Taxonomy)
```json
{
  "correlationId": "corr_fdr_20261114_9f8e7d6c",
  "inquiryStatus": "COMPLETED",
  "verificationOutcome": "CONFIRMED",
  "bankResponseTimestamp": "2026-11-14T13:10:01.420Z",
  "ledgerConfirmation": {
    "accountStatus": "ACTIVE_LIEN_MARKED",
    "beneficiaryConfirmed": true,
    "lienHolderName": "Member Secretary, AICTE",
    "amountMatched": true,
    "maturityDateMatched": true
  },
  "digitalSignature": {
    "signerCertDn": "CN=State Bank of India Corporate Gateway, O=State Bank of India, C=IN",
    "signatureValue": "[Cryptographic signature proving bank origin]"
  }
}
```

#### D. Failure Modes & Graceful Degradation
- **Network Timeout (5,000 ms limit):** Emits structured response `outcome: "UNAVAILABLE"`, `code: "GATEWAY_TIMEOUT"`.
- **Invalid Credentials (401/403):** Emits `outcome: "UNAVAILABLE"`, `code: "AUTHENTICATION_FAILED"`.
- **Indeterminate / Ambiguous Records:** Emits `outcome: "INDETERMINATE"`, `code: "MANUAL_BRANCH_SCRUTINY_REQUIRED"`.

---

## 3. Malware Scanning Contract — ClamAV Container Integration

### 3.1 Current Implementation Status
`scanDocumentForMalware()` (`src/lib/fdr/validation.ts`) inspects the environment variable `CLAMAV_URL`. Because no ClamAV daemon is currently provisioned, the scanner safely returns:
```json
{
  "isClean": true,
  "scannerStatus": "NOT_CONFIGURED",
  "scannerMessage": "ClamAV daemon endpoint not configured; scanning skipped."
}
```
> [!IMPORTANT]
> The application UI explicitly displays `NOT_CONFIGURED`, refusing to present the document as "Malware-Free" or "Certified Clean."

### 3.2 Production ClamAV Integration Architecture
The production scanner integrates via either Unix domain sockets (`/var/run/clamav/clamd.ctl`) or network streaming (`INSTREAM` command over TCP port 3310):

```mermaid
graph LR
    Upload["Document Buffer (<= 15 MB)"] --> Streamer["Stream Chunks (64 KB)"]
    Streamer -->|TCP 3310 'zINSTREAM'| ClamD["ClamAV Daemon (clamd:alpine)"]
    ClamD -->|Result: stream: OK| Clean["Clean Signal"]
    ClamD -->|Result: stream: FOUND| Infected["Quarantine & Block Upload"]
    ClamD -->|Socket Timeout (3,000 ms)| Degrade["Report UNAVAILABLE (Safe Degrade)"]
```

### 3.3 Protocol Specification (`INSTREAM`)
1. Client connects to `tcp://localhost:3310` with an `AbortController` timeout of 3,000 ms.
2. Client sends command prefix `zINSTREAM\0`.
3. Client streams document buffer in 64 KB chunks, each prefixed by a 4-byte big-endian length header.
4. Client terminates stream with a 4-byte zero length header `\0\0\0\0`.
5. Daemon responds:
   - Clean: `stream: OK\0` $\rightarrow$ `scannerStatus: "CLEAN"`.
   - Infected: `stream: <VirusName> FOUND\0` $\rightarrow$ `scannerStatus: "INFECTED"`, immediately aborting upload and deleting storage buffer.
   - Timeout/Error: `scannerStatus: "UNAVAILABLE"`, logging security alert.

---

## 4. Cryptographic Digital Signature Contract — RFC 5652 CMS Validation

### 4.1 Current Implementation Status
`pdfIntegrityAnalyzer.ts` performs structural signature inspection:
- Identifies `/Type /Sig` dictionary objects.
- Extracts `/ByteRange [start1, len1, start2, len2]` arrays.
- Flags appended content following `start2 + len2` (`DOCUMENT_MODIFIED_AFTER_SIGNATURE`).
- Extracts raw X.509 certificate bytes.
- **Limitation:** Does not compute cryptographic CMS digests, evaluate certificate revocation (CRL/OCSP), or validate CA root trust chains.

### 4.2 Production RFC 5652 CMS Validation Pipeline
The complete cryptographic validation pipeline requires 5 sequential cryptographic operations:

```mermaid
graph TD
    PDF["Signed PDF Document"] --> BR["1. ByteRange Boundary Slicing"]
    BR --> DIGEST["2. SHA-256 Content Digest Calculation"]
    BR --> CMS["3. RFC 5652 CMS / PKCS#7 Unpacking"]
    
    CMS --> SIGVAL["4. RSA/ECDSA Signature Verification against Digest"]
    CMS --> CERT["5. X.509 Public Key Certificate Chain"]
    
    CERT --> CA["6. CCA India Root CA Trust Anchor Matching"]
    CERT --> REV["7. Real-Time Revocation Check (OCSP / CRL)"]
    
    SIGVAL --> VERDICT["Cryptographic Signature Verdict"]
    CA --> VERDICT
    REV --> VERDICT
```

### 4.3 Production Signature Contract Requirements
1. **Digest Verification:** The SHA-256 hash of the exact bytes covered by `/ByteRange` must match the `messageDigest` authenticated attribute inside the PKCS#7 signature container.
2. **PKI Trust Anchor:** The signing certificate must chain to an authorized Controller of Certifying Authorities (CCA India) licensed Root CA (e.g., eMudhra, (n)Code, Capricorn, CDAC).
3. **Validity Period:** The document signing timestamp (from an embedded RFC 3161 TSA token) must fall strictly within the certificate's `notBefore` and `notAfter` dates.
4. **Revocation Verification:** System must query the issuing CA's OCSP responder or CRL distribution point, rejecting revoked certificates with `SIGNATURE_CERTIFICATE_REVOKED`.

---

## 5. Unified Integration Status Taxonomy

Across all external systems, FDR Guardian AI enforces a standardized status taxonomy:

| Status Code | Definition | Reviewer UI Representation | FDR Processing Action |
| :--- | :--- | :--- | :--- |
| **`NOT_CONFIGURED`** | Integration endpoint or credentials are intentionally absent | Gray badge with info tooltip: "Service Not Configured" | Processing continues; scrutiny officer notified |
| **`UNAVAILABLE`** | Service endpoint configured but unreachable or timed out | Amber badge with warning: "External Service Offline" | Safe fallback; incomplete check recorded |
| **`PENDING`** | Request dispatched to external network; awaiting callback | Blue pulsing badge: "Awaiting Confirmation" | Scrutiny held in `PENDING_EXTERNAL_CHECK` |
| **`VERIFIED`** | Cryptographically or authoritatively confirmed by issuer | Green badge: "Confirmed by Issuing Authority" | Positive signal recorded in audit log |
| **`FAILED`** | External authority returned explicit mismatch or infection | Red badge: "Mismatch / Threat Detected" | Critical risk finding synthesized (`CRITICAL`) |
| **`INDETERMINATE`** | External authority returned ambiguous or incomplete result | Yellow badge: "Inconclusive - Manual Branch Check"| Escalated to physical branch inspection |

---
*Authored by:* Lead Systems Architect & Application Security Reviewer  
*Timestamp:* 2026-11-14T13:10:00+05:30  
*Deliverable:* `docs/release/stage-h4-external-integration-contracts.md`
