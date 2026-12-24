import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

/** Whether the viewer owns the organization. Only an owner's account carries its billing. */
export function useIsOwner(organizationId: string): boolean {
  const account = useQuery({
    queryKey: ["account", organizationId],
    queryFn: () => api.organizationAccount(organizationId),
  });
  return account.data?.billing != null;
}
