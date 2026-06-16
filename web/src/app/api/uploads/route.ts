import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { createUpload, listUserUploads, ValidationError } from "@/lib/uploads/service";
import { childLogger } from "@/lib/logger";

export const runtime = "nodejs";

const log = childLogger({ module: "api/uploads" });

const MAX_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

export async function POST(req: NextRequest): Promise<NextResponse> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userId = session.user.id;

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form data" }, { status: 400 });
  }

  const fileEntry = formData.get("file");
  if (!(fileEntry instanceof File)) {
    return NextResponse.json(
      { error: "Поле 'file' обязательно" },
      { status: 400 },
    );
  }

  if (fileEntry.size > MAX_SIZE_BYTES) {
    return NextResponse.json(
      { error: "Файл превышает допустимый размер 25 МБ" },
      { status: 413 },
    );
  }

  const arrayBuffer = await fileEntry.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  try {
    const upload = await createUpload({
      userId,
      file: {
        name: fileEntry.name,
        type: fileEntry.type,
        size: fileEntry.size,
        buffer,
      },
    });

    // Возвращаем запись без markdown (может быть большим)
    const { markdown: _markdown, ...rest } = upload;
    return NextResponse.json(rest, { status: 201 });
  } catch (err) {
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    log.error({ err, userId }, "upload failed");
    const message = err instanceof Error ? err.message : "Внутренняя ошибка";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(): Promise<NextResponse> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userId = session.user.id;

  try {
    const list = await listUserUploads(userId);
    // Исключаем markdown из списка (экономия трафика)
    const result = list.map(({ markdown: _markdown, ...rest }) => rest);
    return NextResponse.json(result);
  } catch (err) {
    log.error({ err, userId }, "list uploads failed");
    return NextResponse.json(
      { error: "Не удалось получить список загрузок" },
      { status: 500 },
    );
  }
}
