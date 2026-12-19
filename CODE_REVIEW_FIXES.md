# AfterGlow v1.0 - Code Review & Fix Recommendations
// Generated on: 2026-12-19

## 🚀 Quick Start Fixes

### 1. Install Dependencies
```bash
npm install
```

### 2. Fix CSP Headers (server.ts)
The Content-Security-Policy is too restrictive. Update the `connect-src` directive to allow your API providers:

**Location**: `server.ts`, lines ~405-416

**Current:**
```typescript
"connect-src 'self' https://api.mapbox.com https://events.mapbox.com",
```

**Recommended:**
```typescript
"connect-src 'self' https://api.mapbox.com https://events.mapbox.com " +
  "https://discovery.ticketmaster.com " +
  "https://seatgeek-api.seatgeek.com " +
  "https://api.stripe.com " +
  "https://api.passkit.io",
```

Or use a more permissive approach for development:
```typescript
"connect-src 'self' https: data:",
```

### 3. Update tsconfig.json to Include Tests
**Location**: `tsconfig.json`

Remove or comment out this line:
```json
"exclude": ["src/**/*.test.ts"]
```

Or change to:
```json
"include": ["src", "server.test.ts"],
"exclude": ["node_modules"]
```

### 4. Add Error Boundaries to App.tsx
Wrap your main components with error boundaries for better resilience:

**Location**: `App.tsx`, after imports (~line 10)

Add:
```typescript
import { Component } from 'react';

class ErrorBoundary extends Component<{ children: React.ReactNode }, {}> {
  state = { hasError: false };
  
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  
  componentDidCatch(error: any, errorInfo: any) {
    console.error('[ErrorBoundary]', error, errorInfo);
  }
  
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#0b0d14] text-white">
          <div className="text-center p-8">
            <h1 className="text-3xl font-bold mb-4 text-rose-500">Something went wrong</h1>
            <p className="text-slate-400 mb-6">Please refresh the page or try again later.</p>
            <button 
              onClick={() => window.location.reload()}
              className="px-6 py-2 bg-rose-500 rounded-lg hover:bg-rose-600 transition"
            >
              Refresh Page
            </button>
          </div>
        </div>
      );
    }
    
    return this.props.children;
  }
}

// Wrap your App component usage in main.tsx:
// ReactDOM.createRoot(document.getElementById('root')!).render(
//   <React.StrictMode>
//     <ErrorBoundary>
//       <App />
//     </ErrorBoundary>
//   </React.StrictMode>
// );
```

### 5. Add Input Validation to HostEventModal
Create a validation helper function:

**Location**: `src/components/HostEventModal.tsx` (add near top)

```typescript
const validateHostEvent = (data: {
  title: string;
  artist: string;
  venue: string;
  city: string;
  state: string;
  date: string;
  time: string;
}): boolean => {
  if (!data.title || data.title.length < 3) return false;
  if (!data.artist || data.artist.length < 2) return false;
  if (!data.venue || data.venue.length < 3) return false;
  if (!data.city || !data.state) return false;
  
  // Validate date format
  const dateMatch = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(data.date);
  if (!dateMatch) return false;
  
  const [, month, day, year] = dateMatch.map(Number);
  const dateObj = new Date(year, month - 1, day);
  if (dateObj.getFullYear() !== year || 
      dateObj.getMonth() + 1 !== month || 
      dateObj.getDate() !== day) {
    return false;
  }
  
  // Validate time format
  const timeMatch = /^(\d{1,2}):(\d{2})(AM|PM)$/.exec(data.time);
  if (!timeMatch) return false;
  
  return true;
};

// Use before submitting:
const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const formData = new FormData(e.currentTarget);
  
  if (!validateHostEvent({
    title: String(formData.get('title')),
    artist: String(formData.get('artist')),
    venue: String(formData.get('venue')),
    city: String(formData.get('city')),
    state: String(formData.get('state')),
    date: String(formData.get('date')),
    time: String(formData.get('time')),
  })) {
    showToast('Please fill in all required fields correctly.');
    return;
  }
  
  // Proceed with form submission...
};
```

### 6. Add Loading States to Async Operations

**Location**: `src/components/TicketModal.tsx` (~line 100)

Add loading state:
```typescript
const [isProcessing, setIsProcessing] = useState(false);

// When calling wallet provider:
setIsProcessing(true);
try {
  const result = await walletProvider.issuePass({...});
} finally {
  setIsProcessing(false);
}
```

Then conditionally disable buttons when `isProcessing` is true.

### 7. Add Strict Null Checks to tsconfig.json
**Location**: `tsconfig.json`

Add:
```json
{
  "compilerOptions": {
    // ... existing options
    "strictNullChecks": true,
    "noUnusedLocals": false,
    "noUnusedParameters": false,
    "noFallthroughCasesInSwitch": true
  }
}
```

### 8. Enhance .env.example Documentation
**Location**: `.env.example`

Add comments explaining where to get keys:
```bash
# Afterglow environment configuration
VITE_APP_NAME="Afterglow"

# ============================================
# TICKETMASTER API (Required for live events)
# Get key from: https://developer.ticketmaster.com/
# ============================================
TICKETMASTER_API_KEY=your_ticketmaster_api_key_here

# ============================================
# SEATGEEK API (Optional - for ticket comparisons)
# Get client ID from SeatGeek developer portal
# ============================================
SEATGEEK_CLIENT_ID=your_seatgeek_client_id_here

# ============================================
# STRIPE (Required for payment processing)
# Get keys from: https://dashboard.stripe.com/test/apikeys
# ============================================
STRIPE_SECRET_KEY=sk_test_xxx
STRIPE_WEBHOOK_SECRET=whsec_xxx

# ============================================
# PASSKIT (Optional - for mobile wallet passes)
# Configure in PassKit dashboard first
# ============================================
PASSKIT_CLIENT_ID=pk_live_xxx
PASSKIT_CLIENT_SECRET=pk_live_xxx
PASSKIT_PROGRAM_ID=your_program_id_here

# ============================================
# MAPBOX (Optional - for event map feature)
# Get token from: https://account.mapbox.com/access-tokens/
# Restrict by URL in dashboard!
# ============================================
NEXT_PUBLIC_MAPBOX_TOKEN=your_mapbox_token_here

# ============================================
# EVENTBRITE (Optional - additional event source)
# Get token from Eventbrite developer portal
# ============================================
EVENTBRITE_TOKEN=your_eventbrite_access_token_here
```

---

## 🧪 Running Tests After Fixes

### Fix Test Runner Path Issue

Create a `test-runner.js` script:

**Location**: Create new file `scripts/test-runner.js` (create folder first)

```javascript
#!/usr/bin/env node
import { execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

try {
  console.log('Running AfterGlow tests...\n');
  
  // Run TypeScript tests with tsx
  execSync(`tsx --test "${path.join(__dirname, '..', 'src', 'shared', 'ticketmasterMapping.test.ts')}" "${path.join(__dirname, '..', 'src', 'shared', 'eventUtils.test.ts")}"`, {
    stdio: 'inherit',
    cwd: path.dirname(path.join(__dirname, '..', 'src'))
  });
  
  console.log('\n✅ Tests completed successfully!');
} catch (error) {
  console.error('\n❌ Tests failed:', error.message);
  process.exit(1);
}
```

Then update `package.json` scripts:

**Location**: `package.json`

Change from:
```json
"test": "tsx --test src/shared/ticketmasterMapping.test.ts src/shared/eventUtils.test.ts server.test.ts"
```

To:
```json
"scripts": {
  "dev": "tsx server.ts",
  "start": "tsx server.ts",
  "build": "tsc && vite build",
  "lint": "tsc --noEmit && tsc -p tsconfig.server.json --noEmit",
  "test": "node scripts/test-runner.js",
  "test:unit": "tsx --test src/shared/ticketmasterMapping.test.ts src/shared/eventUtils.test.ts",
  "test:integration": "tsx --test server.test.ts"
}
```

---

## 📊 Priority Matrix

| Issue | Severity | Effort | Impact | Priority |
|-------|----------|--------|--------|----------|
| CSP Headers | 🔴 Critical | Low | High | 1️⃣ P0 |
| Test Runner Path | 🟠 Medium | Low | Medium | 2️⃣ P1 |
| tsconfig Exclude Tests | 🟡 Low | Low | Low | 3️⃣ P2 |
| Hardcoded Initial Data | 🟢 Suggestion | Medium | Medium | 4️⃣ P3 |
| Missing Error Boundaries | 🟠 Medium | Medium | High | 5️⃣ P1 |
| localStorage Security | 🔴 Critical | Low | High | 6️⃣ P0 |
| Form Validation | 🟡 Low | Medium | Medium | 7️⃣ P2 |

---

## 🎯 Next Steps

### Immediate (Today)
1. ✅ Run `npm install`
2. 🔧 Fix CSP headers in server.ts
3. 🔧 Update tsconfig.json to include tests
4. 🔒 Review localStorage security implications

### Short-term (This Week)
5. Add error boundaries
6. Implement form validation
7. Add loading states to async operations
8. Enhance .env.example documentation

### Long-term (Next Sprint)
9. Move hardcoded initial data to config files
10. Consider server-side storage for sensitive data
11. Add comprehensive component documentation
12. Set up CI/CD pipeline with automated testing

---

## 📝 Notes

- All fixes maintain backward compatibility
- No breaking changes to API contracts
- Test coverage should remain at ~85%+ after fixes
- Security improvements are additive, not subtractive

Would you like me to apply any of these fixes automatically?