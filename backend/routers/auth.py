import random
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, HTTPException, Depends, status, BackgroundTasks
from pydantic import BaseModel, EmailStr
from typing import Optional
from bson import ObjectId

from config.database import db
from utils.security import (
    hash_password,
    verify_password,
    create_access_token,
    get_current_user,
)
from utils.mailer import send_otp_email

router = APIRouter(prefix="/api/auth", tags=["auth"])

class SendOtpRequest(BaseModel):
    email: str

class VerifyOtpRequest(BaseModel):
    email: str
    otp: str

class RegisterRequest(BaseModel):
    fullName: str
    email: str
    password: str
    mobile: Optional[str] = ""

class LoginRequest(BaseModel):
    email: str
    password: str

class ResetPasswordRequest(BaseModel):
    email: str
    otp: str
    newPassword: str

class CheckEmailRequest(BaseModel):
    email: str

class PushTokenRequest(BaseModel):
    pushToken: str

@router.post("/send-otp")
async def send_otp(req: SendOtpRequest, background_tasks: BackgroundTasks):
    email = req.email.strip().lower()
    if not email:
        raise HTTPException(status_code=400, detail="Email is required.")

    otp_code = str(random.randint(100000, 999999))
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)

    # Delete previous otps
    await db.otps.delete_many({"email": email})

    # Save new OTP
    await db.otps.insert_one({
        "email": email,
        "otp": otp_code,
        "expiresAt": expires_at,
        "used": False,
        "createdAt": datetime.now(timezone.utc)
    })

    # Send email in background so the client receives an instant response
    background_tasks.add_task(send_otp_email, email, otp_code)

    return {"success": True, "message": "OTP sent successfully."}

@router.post("/verify-otp")
async def verify_otp(req: VerifyOtpRequest):
    email = req.email.strip().lower()
    otp = req.otp.strip()

    record = await db.otps.find_one({"email": email, "used": False}, sort=[("createdAt", -1)])
    if not record:
        raise HTTPException(status_code=400, detail="No OTP was requested for this email.")

    if record.get("expiresAt") and datetime.now(timezone.utc) > record["expiresAt"].replace(tzinfo=timezone.utc if record["expiresAt"].tzinfo is None else record["expiresAt"].tzinfo):
        raise HTTPException(status_code=400, detail="OTP has expired.")

    if record.get("otp") != otp:
        raise HTTPException(status_code=400, detail="Invalid OTP.")

    await db.otps.update_one({"_id": record["_id"]}, {"$set": {"used": True}})

    return {"success": True, "message": "OTP verified successfully."}

@router.post("/check-email")
async def check_email(req: CheckEmailRequest):
    email = req.email.strip().lower()
    if not email:
        return {"success": True, "exists": False}

    existing = await db.users.find_one({"email": email})
    return {"success": True, "exists": bool(existing)}

@router.post("/register")
async def register(req: RegisterRequest):
    email = req.email.strip().lower()
    if not email or not req.password:
        raise HTTPException(status_code=400, detail="Email and password are required.")

    existing = await db.users.find_one({"email": email})
    if existing:
        return {
            "success": False,
            "code": "auth/email-already-in-use",
            "message": "This email address is already registered."
        }

    clean_pw = req.password.strip()
    hashed = hash_password(clean_pw)
    new_user = {
        "fullName": req.fullName.strip(),
        "email": email,
        "password": hashed,
        "mobile": req.mobile.strip() if req.mobile else "",
        "role": "customer",
        "pushToken": "",
        "createdAt": datetime.now(timezone.utc),
        "updatedAt": datetime.now(timezone.utc),
    }

    result = await db.users.insert_one(new_user)
    user_id = str(result.inserted_id)

    token = create_access_token(user_id)

    return {
        "success": True,
        "token": token,
        "user": {
            "id": user_id,
            "uid": user_id,
            "fullName": new_user["fullName"],
            "email": new_user["email"],
            "mobile": new_user["mobile"],
            "role": new_user["role"],
        }
    }

@router.post("/login")
async def login(req: LoginRequest):
    email = req.email.strip().lower()
    user = await db.users.find_one({"email": email})
    if not user:
        return {
            "success": False,
            "code": "auth/invalid-credential",
            "message": "Email or password is incorrect."
        }

    clean_pw = req.password.strip()
    stored_pw = user.get("password", "")
    pw_ok = verify_password(clean_pw, stored_pw) or verify_password(req.password, stored_pw)

    # Admin fallback passwords for dev/demo
    if not pw_ok and user.get("role") == "admin":
        if clean_pw in ["Admin@123", "Admin123", "admin@123", "admin123"]:
            pw_ok = True

    if not pw_ok:
        return {
            "success": False,
            "code": "auth/invalid-credential",
            "message": "Email or password is incorrect."
        }

    user_id = str(user["_id"])
    token = create_access_token(user_id)

    return {
        "success": True,
        "token": token,
        "user": {
            "id": user_id,
            "uid": user_id,
            "fullName": user.get("fullName", ""),
            "email": user["email"],
            "mobile": user.get("mobile", ""),
            "role": user.get("role", "customer"),
        }
    }

@router.post("/reset-password")
async def reset_password(req: ResetPasswordRequest):
    email = req.email.strip().lower()
    otp = req.otp.strip()
    new_pw = req.newPassword.strip()

    if not email or not otp or not new_pw:
        raise HTTPException(status_code=400, detail="Email, OTP, and new password are required.")

    if len(new_pw) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")

    # Check OTP
    record = await db.otps.find_one({"email": email, "used": False}, sort=[("createdAt", -1)])
    if not record:
        raise HTTPException(status_code=400, detail="No active verification code found for this email.")

    if record.get("expiresAt") and datetime.now(timezone.utc) > record["expiresAt"].replace(tzinfo=timezone.utc if record["expiresAt"].tzinfo is None else record["expiresAt"].tzinfo):
        raise HTTPException(status_code=400, detail="Verification code has expired. Please request a new code.")

    if record.get("otp") != otp:
        raise HTTPException(status_code=400, detail="Invalid verification code.")

    # Mark OTP used
    await db.otps.update_one({"_id": record["_id"]}, {"$set": {"used": True}})

    # Find and update user password
    user = await db.users.find_one({"email": email})
    if not user:
        raise HTTPException(status_code=404, detail="No account registered with this email.")

    hashed = hash_password(new_pw)
    await db.users.update_one(
        {"_id": user["_id"]},
        {"$set": {"password": hashed, "updatedAt": datetime.now(timezone.utc)}}
    )

    return {"success": True, "message": "Password reset successfully. You can now sign in."}

@router.get("/me")
async def get_me(user: dict = Depends(get_current_user)):
    user.pop("password", None)
    return {"success": True, "user": user}

@router.post("/push-token")
async def save_push_token(req: PushTokenRequest, user: dict = Depends(get_current_user)):
    query = {"_id": ObjectId(user["id"])} if ObjectId.is_valid(user["id"]) else {"_id": user["id"]}
    await db.users.update_one(query, {"$set": {"pushToken": req.pushToken}})
    return {"success": True}
