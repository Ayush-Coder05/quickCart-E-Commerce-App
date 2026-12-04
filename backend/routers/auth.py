import random
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, HTTPException, Depends, status, BackgroundTasks
from pydantic import BaseModel, EmailStr
from typing import Optional
from bson import ObjectId
from pymongo.errors import DuplicateKeyError

from config.database import db
from utils.security import (
    hash_password,
    verify_password,
    create_access_token,
    get_current_user,
)
from utils.mailer import send_otp_email

router = APIRouter(prefix="/api/auth", tags=["auth"])

SIGNUP_OTP_PURPOSE = "signup"
RESET_OTP_PURPOSE = "password-reset"

class SendOtpRequest(BaseModel):
    email: str

class VerifyOtpRequest(BaseModel):
    email: str
    otp: str

class RegisterRequest(BaseModel):
    fullName: str
    email: str
    password: str
    otp: str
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

@router.post("/send-signup-otp")
async def send_signup_otp(req: SendOtpRequest, background_tasks: BackgroundTasks):
    return await issue_otp(req.email, background_tasks, purpose=SIGNUP_OTP_PURPOSE)


# Older clients use /send-otp for password resets.
@router.post("/send-otp", include_in_schema=False)
@router.post("/send-reset-otp")
async def send_reset_otp(req: SendOtpRequest, background_tasks: BackgroundTasks):
    return await issue_otp(req.email, background_tasks, purpose=RESET_OTP_PURPOSE)


async def issue_otp(email: str, background_tasks: BackgroundTasks, *, purpose: str):
    email = email.strip().lower()
    if not email:
        raise HTTPException(status_code=400, detail="Email is required.")
    account = await db.users.find_one({"email": email}, {"_id": 1})
    if purpose == RESET_OTP_PURPOSE and not account:
        raise HTTPException(status_code=404, detail="No account is registered with this email.")
    if purpose == SIGNUP_OTP_PURPOSE and account:
        raise HTTPException(status_code=409, detail="This email address is already registered.")

    otp_code = str(random.randint(100000, 999999))
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)

    await db.otps.delete_many({"email": email, "purpose": purpose})

    # Save new OTP
    await db.otps.insert_one({
        "email": email,
        "purpose": purpose,
        "otp": otp_code,
        "expiresAt": expires_at,
        "used": False,
        "createdAt": datetime.now(timezone.utc)
    })

    # Send email in background so the client receives an instant response
    background_tasks.add_task(send_otp_email, email, otp_code)

    return {"success": True, "message": "OTP sent successfully."}

async def claim_otp(email: str, otp: str, *, purpose: str) -> ObjectId:
    record = await db.otps.find_one(
        {"email": email, "purpose": purpose, "used": False}, sort=[("createdAt", -1)]
    )
    if not record:
        raise HTTPException(status_code=400, detail="No OTP was requested for this email.")

    if record.get("expiresAt") and datetime.now(timezone.utc) > record["expiresAt"].replace(tzinfo=timezone.utc if record["expiresAt"].tzinfo is None else record["expiresAt"].tzinfo):
        raise HTTPException(status_code=400, detail="OTP has expired.")

    if record.get("otp") != otp:
        raise HTTPException(status_code=400, detail="Invalid OTP.")

    result = await db.otps.update_one({"_id": record["_id"], "used": False}, {"$set": {"used": True}})
    if not result.matched_count:
        raise HTTPException(status_code=400, detail="OTP has already been used or replaced. Request a new code.")
    return record["_id"]


@router.post("/verify-otp")
async def verify_otp(req: VerifyOtpRequest):
    await claim_otp(req.email.strip().lower(), req.otp.strip(), purpose=SIGNUP_OTP_PURPOSE)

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
    clean_pw = req.password.strip()
    if not email or not clean_pw:
        raise HTTPException(status_code=400, detail="Email and password are required.")
    if len(clean_pw.encode("utf-8")) > 72:
        raise HTTPException(status_code=400, detail="Password is too long. Use at most 72 bytes.")

    email_in_use = {
        "success": False,
        "code": "auth/email-already-in-use",
        "message": "This email address is already registered."
    }
    if await db.users.find_one({"email": email}):
        return email_in_use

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

    otp_id = await claim_otp(email, req.otp.strip(), purpose=SIGNUP_OTP_PURPOSE)
    try:
        result = await db.users.insert_one(new_user)
    except DuplicateKeyError:
        return email_in_use
    except Exception:
        await db.otps.update_one({"_id": otp_id}, {"$set": {"used": False}})
        raise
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

    user = await db.users.find_one({"email": email}, {"_id": 1})
    if not user:
        raise HTTPException(status_code=404, detail="No account registered with this email.")

    await claim_otp(email, otp, purpose=RESET_OTP_PURPOSE)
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
