import { z } from "zod";
import { first, run } from "@/lib/data";
import {
  DUPLICATE_MESSAGE,
  IP_LIMIT_PER_HOUR,
  MAX_BODY_BYTES,
  RATE_WINDOW_MS,
  STUDENT_LIMIT_PER_HOUR,
  bodyTooLarge,
  bucketStart,
  clientIp,
  isOverLimit,
  retryAfterSeconds,
} from "@/lib/registration-guard";
const input=z.object({eventId:z.string(),studentId:z.string().trim().regex(/^\d{6,12}$/),fullName:z.string().trim().min(2).max(100),className:z.string().trim().min(2).max(80),phone:z.string().trim().regex(/^(0|\+84)\d{9,10}$/),email:z.string().trim().email(),confirmation:z.literal(true),website:z.string().optional()});

// SEC-2026-12-14-375: đếm bền vững trên D1 theo IP + MSSV (chỉ lưu băm SHA-256,
// không lưu IP/MSSV thô), cửa sổ cố định 1 giờ. Bảng tạo lười để bản vá an toàn
// ngay cả khi migration 0003 chưa chạy; migration vẫn kèm theo để quản trị rõ ràng.
async function hashKey(kind:string,value:string,bucket:number){
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(`${kind}:${value}`));
 const hex=[...new Uint8Array(digest)].map((b)=>b.toString(16).padStart(2,"0")).join("");
 return `${kind}:${hex}:${bucket}`;
}
async function bump(kind:string,value:string,bucket:number,expiresAt:number){
 const row=await first("INSERT INTO registration_rate_limits (key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count",await hashKey(kind,value,bucket),expiresAt);
 return Number(row?.count??1);
}
async function rateLimited(request:Request,studentId:string){
 const now=Date.now();const bucket=bucketStart(now);const expiresAt=bucket+RATE_WINDOW_MS;
 await run("CREATE TABLE IF NOT EXISTS registration_rate_limits (key TEXT PRIMARY KEY,count INTEGER NOT NULL,expires_at INTEGER NOT NULL)");
 await run("DELETE FROM registration_rate_limits WHERE expires_at<=?",now);
 const ipCount=await bump("ip",clientIp(request.headers),bucket,expiresAt);
 const studentCount=await bump("student",studentId,bucket,expiresAt);
 return isOverLimit(ipCount,IP_LIMIT_PER_HOUR)||isOverLimit(studentCount,STUDENT_LIMIT_PER_HOUR)
  ? Response.json({message:"Bạn thao tác quá nhanh. Vui lòng thử lại sau."},{status:429,headers:{"Retry-After":String(retryAfterSeconds(now))}})
  : null;
}

export async function POST(request:Request) {
 try {
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return Response.json({message:"Yêu cầu không hợp lệ."},{status:403});
 if(bodyTooLarge(request.headers.get("content-length"),0))return Response.json({message:"Nội dung gửi lên quá lớn."},{status:413});
 const raw=await request.text();
 if(bodyTooLarge(null,new TextEncoder().encode(raw).byteLength))return Response.json({message:"Nội dung gửi lên quá lớn."},{status:413});
 let parsed:unknown;try{parsed=JSON.parse(raw);}catch{return Response.json({message:"Yêu cầu không hợp lệ."},{status:400});}
 const b=input.parse(parsed);if(b.website)return Response.json({message:"Yêu cầu không hợp lệ."},{status:400});
 const limited=await rateLimited(request,b.studentId);if(limited)return limited;
 const e=await first("SELECT * FROM events WHERE id=?",b.eventId);if(!e||!e.registration_open||e.status!=="REGISTRATION_OPEN")return Response.json({message:"Đăng ký chưa mở hoặc đã đóng."},{status:409});
 const code=(b.eventId.startsWith("teambuilding")?"TB26":"EV")+"-"+crypto.randomUUID().replaceAll("-","").toUpperCase();
 const now=new Date().toISOString();
 const r=await run("INSERT INTO registrations (id,ticket_code,event_id,student_id,full_name,class_name,phone,email,confirmation,status,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,1,'REGISTERED',?,? WHERE EXISTS (SELECT 1 FROM events e WHERE e.id=? AND e.registration_open=1 AND e.status='REGISTRATION_OPEN' AND (e.capacity IS NULL OR (SELECT COUNT(*) FROM registrations r WHERE r.event_id=e.id AND r.status!='CANCELLED') < e.capacity))",crypto.randomUUID(),code,b.eventId,b.studentId,b.fullName,b.className,b.phone,b.email.toLowerCase(),now,now,b.eventId);
 if(!r.meta.changes)return Response.json({message:"Sự kiện đã đủ suất hoặc vừa đóng đăng ký."},{status:409});
 return Response.json({ticketCode:code,event:e.title,message:"Đăng ký thành công. Hãy lưu đường dẫn vé; chưa có email tự động."});
 }catch(e){console.error(e);const duplicate=String(e).includes("UNIQUE");return Response.json({message:e instanceof z.ZodError ? "Kiểm tra MSSV (6–12 chữ số), điện thoại và các trường bắt buộc." : duplicate ? DUPLICATE_MESSAGE : "Chưa thể đăng ký. Vui lòng thử lại."},{status:duplicate?409:400});}
}
