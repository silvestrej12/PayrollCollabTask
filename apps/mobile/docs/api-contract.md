# Mobile API Contract (UI-First Draft)

> **Status:** Draft for Web / Backend Team Review  
> **Scope:** Data shapes required by the mobile app screens. Does not prescribe a database schema.  
> **Source of truth:** Server timestamps (`ISO 8601` strings) are authoritative for attendance and QR expiration; the mobile device clock is never trusted for attendance recording.

---

## Shared Types

```ts
export interface AttendanceRecord {
  date: string; // YYYY-MM-DD
  status: 'present' | 'absent';
  timeIn: string | null;  // ISO 8601 timestamp or null
  timeOut: string | null; // ISO 8601 timestamp or null
}

export interface ScanPayload {
  siteId: string;
  token: string;
  expiresAt: string; // ISO 8601 timestamp
}
```

---

## Draft Endpoints

### 1. `POST /auth/totp/setup` (`TotpService.setup`)

Enrolls the authenticated employee's device for 6-digit RFC 6238 TOTP (30-second step, SHA-1).

- **Request body (assumed):**
  ```json
  {
    "accountLabel": "EMP-001"
  }
  ```
- **Response `200 OK` (assumed):**
  ```json
  {
    "secret": "BASE32SECRET",
    "otpauthUrl": "otpauth://totp/Paylo%20Payroll:EMP-001?secret=BASE32SECRET&issuer=Paylo%20Payroll&period=30",
    "accountLabel": "EMP-001",
    "issuer": "Paylo Payroll"
  }
  ```

---

### 2. `POST /auth/totp/verify` (`TotpService.verify`)

Verifies a 6-digit TOTP code against the server's clock.

- **Request body (assumed):**
  ```json
  {
    "code": "123456"
  }
  ```
- **Response `200 OK` (assumed):**
  ```json
  {
    "valid": true,
    "serverTimestamp": "2026-12-17T01:15:00.000Z",
    "message": "Code verified by server."
  }
  ```
- **Error `400 / 401` (assumed):** `{ "valid": false, "message": "Invalid or expired 6-digit code." }`

---

### 3. `POST /attendance/scan` (`AttendanceService.scanQr`)

Submits a scanned branch QR payload (`ScanPayload`) to record a clock-in or clock-out using the server timestamp.

- **Request body (assumed):**
  ```json
  {
    "siteId": "BRANCH-MAIN-01",
    "token": "QR-LIVE-ABC123",
    "expiresAt": "2026-12-17T01:20:00.000Z"
  }
  ```
- **Response `200 OK` (assumed):**
  ```json
  {
    "accepted": true,
    "action": "clock_in",
    "serverTimestamp": "2026-12-17T01:15:00.000Z",
    "record": {
      "date": "2026-12-17",
      "status": "present",
      "timeIn": "2026-12-17T01:15:00.000Z",
      "timeOut": null
    },
    "message": "Clocked in at BRANCH-MAIN-01."
  }
  ```
- **Error `400 / 410` (assumed):** Expired or malformed QR payload (`EXPIRED_QR` / `INVALID_QR`).

---

### 4. `GET /attendance?month=YYYY-MM` (`RecordsService.getMonthlyAttendance`)

Fetches the employee's attendance records and applicable holidays for the requested calendar month.

- **Query parameter:** `month=YYYY-MM` (e.g. `2026-12`)
- **Response `200 OK` (assumed):**
  ```json
  {
    "month": "2026-12",
    "serverTimestamp": "2026-12-17T01:15:00.000Z",
    "records": [
      {
        "date": "2026-12-01",
        "status": "present",
        "timeIn": "2026-12-01T08:55:00+08:00",
        "timeOut": "2026-12-01T18:05:00+08:00"
      },
      {
        "date": "2026-12-09",
        "status": "absent",
        "timeIn": null,
        "timeOut": null
      }
    ],
    "holidays": [
      {
        "date": "2026-12-25",
        "name": "Christmas Day"
      }
    ]
  }
  ```

---

## Open Questions for the Web / Backend Team

1. **Auth header / session:** Will mobile requests authenticate with a Supabase JWT (`Authorization: Bearer <token>`) or a custom session token?
2. **QR `scan` toggle vs explicit action:** Should `POST /attendance/scan` automatically alternate between `clock_in` and `clock_out` for the current shift day, or will the QR payload / request body specify the intended action?
3. **Today's status:** Can `AttendanceService.getTodayStatus()` be derived from `GET /attendance?month=YYYY-MM` on the client, or should we confirm if `GET /attendance` always returns today's partial record (`timeIn` set, `timeOut: null`)?
4. **Holidays in monthly response:** Does `GET /attendance?month=YYYY-MM` include `holidays` for the branch/region, or will holidays come from a separate agreed endpoint later?
5. **TOTP `setup` re-enrollment:** If an employee already has a TOTP secret, should `POST /auth/totp/setup` return an error unless explicitly reset, or rotate the secret?
6. **Timezone format:** Should `timeIn` / `timeOut` be returned in UTC (`Z`) or branch-local offset (`+08:00`)?
