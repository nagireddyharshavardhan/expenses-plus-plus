import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/session";
import { getDashboardData } from "@/lib/finance";

export async function GET(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  try {
    const month = request.nextUrl.searchParams.get("month") || undefined;
    const data = await getDashboardData(user.id, month, user.currency);
    return NextResponse.json(data);
  } catch (error) {
    console.error("[Dashboard GET]", error);
    return NextResponse.json(
      { error: "Failed to load dashboard data" },
      { status: 500 }
    );
  }
}
