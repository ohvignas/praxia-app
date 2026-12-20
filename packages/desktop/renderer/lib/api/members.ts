import { apiFetch } from "./client";

export type MemberRole = "admin" | "lawyer" | "assistant";
export type SeatStatus = "active" | "invited" | "suspended";

export interface MemberDto {
  id: string;
  cabinet_id: string;
  name: string;
  email: string;
  role: MemberRole;
  seat_status: SeatStatus;
  created_at: string;
}

export interface MembersListResponse {
  data: MemberDto[];
}

export async function listMembers(): Promise<MembersListResponse> {
  return apiFetch<MembersListResponse>("/v1/members");
}

export async function createMember(input: {
  name: string;
  email: string;
  role: MemberRole;
}): Promise<MemberDto> {
  return apiFetch<MemberDto>("/v1/members", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
