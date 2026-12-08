import os
import uvicorn
from datetime import datetime, timezone
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

load_dotenv()

from config.database import db
from routers import auth, products, categories, banners, orders, addresses, users, cities, upload
from utils.catalog_media import CatalogMediaFiles

uploads_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "uploads")
os.makedirs(uploads_dir, exist_ok=True)

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Test MongoDB connection on startup
    try:
        await db.command("ping")
        await db.users.create_index("email", unique=True)
        print("\n🚀 QuickCart Python FastAPI server starting up...")
        print(f"✅ MongoDB connected to database '{db.name}'\n")
    except Exception as e:
        print(f"❌ MongoDB initialization error: {e}")
    yield

app = FastAPI(
    title="QuickCart API",
    description="Python FastAPI backend with MongoDB for QuickCart grocery app",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS Middleware (allows mobile devices and web browsers to connect)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount Static Files for Uploads
app.mount("/uploads", CatalogMediaFiles(directory=uploads_dir), name="uploads")

# Mount API Routers
app.include_router(auth.router)
app.include_router(upload.router)
app.include_router(products.router)
app.include_router(categories.router)
app.include_router(banners.router)
app.include_router(orders.router)
app.include_router(addresses.router)
app.include_router(users.router)
app.include_router(cities.router)

@app.get("/api/health")
async def health_check():
    return {
        "status": "ok",
        "service": "QuickCart Python FastAPI Backend",
        "database": f"MongoDB ({db.name})",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }

if __name__ == "__main__":
    port = int(os.getenv("PORT", 5000))
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=True)
