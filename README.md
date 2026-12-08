# QuickCart 🛒

⚡ Quick-commerce mobile & web application with a **Python FastAPI** backend, **MongoDB** database, and an **Expo (React Native)** frontend.

---

## 📁 Repository Structure

```
quickCart00000/
├── backend/                  # 🐍 Python FastAPI Backend
│   ├── .env                  # Backend configuration (PORT, MONGODB_URI, JWT_SECRET)
│   ├── requirements.txt      # FastAPI, Motor, Pydantic, Bcrypt, PyJWT dependencies
│   ├── main.py               # Main API application & CORS
│   ├── config/               # Asynchronous MongoDB (Motor) connection
│   ├── routers/              # API Endpoints (/api/auth, /api/products, /api/orders, etc.)
│   └── utils/                # Password hashing, JWT tokens, and SMTP email dispatcher
│
├── frontend/                 # 📱 Expo (React Native) Frontend
│   ├── app/                  # Expo Router file-based screens
│   ├── components/           # Reusable UI components
│   ├── services/             # Client services (orders, addresses, products)
│   ├── utils/                # API client (api.ts), session management, currency
│   ├── assets/               # Fonts, images, and branding assets
│   ├── package.json          # React Native & Expo SDK 54 dependencies
│   └── tsconfig.json         # TypeScript configuration
│
├── docs/                     # 📄 Project documentation & presentations
├── start-backend.bat         # 🚀 1-Click script to run FastAPI server
└── start-frontend.bat        # 🚀 1-Click script to run Expo frontend
```

---

## 🚀 Getting Started

### 1. Prerequisites
- **Python 3.10+** (tested on Python 3.14)
- **Node.js 18+** & npm
- **MongoDB** running locally on `mongodb://127.0.0.1:27017`

### 2. Start the Backend (Python FastAPI)
Double-click `start-backend.bat` or run:
```powershell
cd backend
python -m pip install -r requirements.txt
python -m uvicorn main:app --host 0.0.0.0 --port 5000 --reload
```
- **API URL**: `http://localhost:5000`
- **Interactive Swagger Docs**: `http://localhost:5000/docs`

### 3. Start the Frontend (Expo / React Native)
Double-click `start-frontend.bat` or run:
```powershell
cd frontend
npx expo start
```
- Press **`a`** to open in Android Emulator / Device.
- Press **`w`** to open in Web Browser.
- Scan the QR code with **Expo Go** on your phone.

### MongoDB product photos

Camera and gallery photos up to 5 MB are stored in the product document. FastAPI serves each saved upload at a versioned URL. The `All` product holds the shared image for records linked by a parent product ID, common product ID, or SKU. Older seeded records are linked by their catalogue IDs. A location edit overrides the shared image for that record until the next `All` update. Customer and admin screens read the effective photo through the API. Photo writes require a signed-in QuickCart admin.

### Stock allocations

The `All` product is the master inventory for its linked locations. Open **Available Items** and use **Edit allocations** to change the total stock and location allocations together. The editor loads the latest MongoDB counts and saves when the allocations fit within the total. Checkout for an overallocated product resumes after its inventory is corrected.

Use **Preview bulk correction** in **Available Items** to review every overallocated product. The preview shows the current and proposed allocations for each location. **Confirm update** backs up the current allocations in MongoDB's `inventoryCorrectionBackups` collection and applies the correction. The master stock remains the inventory limit. **Preview equal distribution** divides a selected master's stock evenly among its linked locations, assigning any remainder in location order.

FastAPI saves manual allocations in a MongoDB transaction on replica sets and sharded clusters. Standalone MongoDB uses the existing atomic inventory journal and revision checks. Pending changes are recovered on the next inventory request. Checkout IDs prevent retries from deducting stock again. A cancellation restores only stock recorded as deducted for that order.

---

## 🔑 Test Accounts in MongoDB

| Role | Email | Password |
| :--- | :--- | :--- |
| **Customer** | `rajputayush18012004@gmail.com` | `raj654321` |
| **Admin** | `admin@quickcart.com` | `Admin123` |
