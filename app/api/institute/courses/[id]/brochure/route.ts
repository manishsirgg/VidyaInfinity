import path from "node:path";
import { NextResponse } from "next/server";

import { requireApiUser } from "@/lib/auth/api-auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

type Params = { params: Promise<{ id: string }> };
const MAX_BROCHURE_BYTES = 10 * 1024 * 1024;
const BUCKET = "course-media";

function safeName(value: string) {
  return path.basename(value || "course-brochure.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
}

async function getOwnedCourse(userId: string, courseId: string) {
  const admin = getSupabaseAdmin();
  if (!admin.ok) return { error: admin.error, admin: null, instituteId: null, course: null };
  const { data: institute, error: instituteError } = await admin.data
    .from("institutes").select("id").eq("user_id", userId).maybeSingle<{ id: string }>();
  if (instituteError) return { error: instituteError.message, admin: null, instituteId: null, course: null };
  if (!institute) return { error: "Institute record not found", admin: null, instituteId: null, course: null };
  const { data: course, error: courseError } = await admin.data
    .from("courses")
    .select("id,brochure_file_path")
    .eq("id", courseId).eq("institute_id", institute.id).eq("is_deleted", false).maybeSingle<{ id: string; brochure_file_path: string | null }>();
  if (courseError) return { error: courseError.message, admin: null, instituteId: institute.id, course: null };
  if (!course) return { error: "Course not found", admin: null, instituteId: institute.id, course: null };
  return { error: null, admin: admin.data, instituteId: institute.id, course };
}

export async function POST(request: Request, { params }: Params) {
  const auth = await requireApiUser("institute", { requireApproved: false });
  if ("error" in auth) return auth.error;
  const { id: courseId } = await params;
  const owned = await getOwnedCourse(auth.user.id, courseId);
  if (owned.error || !owned.admin || !owned.instituteId || !owned.course) {
    return NextResponse.json({ error: owned.error ?? "Unable to access course" }, { status: owned.error === "Course not found" ? 404 : 500 });
  }

  const form = await request.formData();
  const file = form.get("brochure");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a PDF brochure to upload." }, { status: 400 });
  if (file.type !== "application/pdf" || !file.name.toLowerCase().endsWith(".pdf")) {
    return NextResponse.json({ error: "Only PDF brochures are supported." }, { status: 400 });
  }
  if (file.size <= 0 || file.size > MAX_BROCHURE_BYTES) {
    return NextResponse.json({ error: "The brochure must be smaller than or equal to 10 MB." }, { status: 400 });
  }

  const filename = safeName(file.name);
  const storagePath = `${owned.instituteId}/${courseId}/brochures/${Date.now()}-${filename}`;
  const { error: uploadError } = await owned.admin.storage.from(BUCKET).upload(storagePath, file, {
    contentType: "application/pdf",
    upsert: false,
  });
  if (uploadError) return NextResponse.json({ error: uploadError.message }, { status: 500 });

  const publicUrl = owned.admin.storage.from(BUCKET).getPublicUrl(storagePath).data.publicUrl;
  const { error: updateError } = await owned.admin.from("courses").update({
    brochure_file_path: storagePath,
    brochure_file_name: file.name,
    brochure_file_url: publicUrl,
    brochure_uploaded_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).eq("id", courseId).eq("institute_id", owned.instituteId);
  if (updateError) {
    await owned.admin.storage.from(BUCKET).remove([storagePath]);
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  if (owned.course.brochure_file_path && owned.course.brochure_file_path !== storagePath) {
    await owned.admin.storage.from(BUCKET).remove([owned.course.brochure_file_path]);
  }
  return NextResponse.json({ ok: true, fileName: file.name, url: publicUrl });
}

export async function DELETE(_: Request, { params }: Params) {
  const auth = await requireApiUser("institute", { requireApproved: false });
  if ("error" in auth) return auth.error;
  const { id: courseId } = await params;
  const owned = await getOwnedCourse(auth.user.id, courseId);
  if (owned.error || !owned.admin || !owned.instituteId || !owned.course) {
    return NextResponse.json({ error: owned.error ?? "Unable to access course" }, { status: owned.error === "Course not found" ? 404 : 500 });
  }
  if (owned.course.brochure_file_path) {
    const { error: removeError } = await owned.admin.storage.from(BUCKET).remove([owned.course.brochure_file_path]);
    if (removeError) return NextResponse.json({ error: removeError.message }, { status: 500 });
  }
  const { error } = await owned.admin.from("courses").update({
    brochure_file_path: null,
    brochure_file_name: null,
    brochure_file_url: null,
    brochure_uploaded_at: null,
    updated_at: new Date().toISOString(),
  }).eq("id", courseId).eq("institute_id", owned.instituteId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
