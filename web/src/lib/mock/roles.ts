export interface RoleItem {
  id: string;
  name: string;
  membersCount: number;
  accessibleFoldersCount: number;
  agendaManagement: boolean;
  members: string[];
  accessibleFolders: string[];
}

let rolesData: RoleItem[] = [
  {
    id: "r-1",
    name: "Équipe technique",
    membersCount: 4,
    accessibleFoldersCount: 3,
    agendaManagement: true,
    members: ["Awa Mbarga", "Samuel Eto"],
    accessibleFolders: [
      "Présentation de l'entreprise",
      "Procédures",
      "Catalogue des prestations",
    ],
  },
  {
    id: "r-2",
    name: "Équipe commerciale",
    membersCount: 6,
    accessibleFoldersCount: 2,
    agendaManagement: false,
    members: ["Karim Bello", "Fatou Ndiaye"],
    accessibleFolders: [
      "Présentation de l'entreprise",
      "Catalogue des prestations",
    ],
  },
];

export async function getRoles(): Promise<RoleItem[]> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  return rolesData.map((r) => ({ ...r }));
}

export async function createRole(
  data: Omit<RoleItem, "id" | "membersCount" | "accessibleFoldersCount">
): Promise<RoleItem> {
  await new Promise((resolve) => setTimeout(resolve, 60));
  const newRole: RoleItem = {
    ...data,
    id: `r-${Date.now()}`,
    membersCount: data.members.length,
    accessibleFoldersCount: data.accessibleFolders.length,
  };
  rolesData = [...rolesData, newRole];
  return { ...newRole };
}

export async function updateRole(
  id: string,
  data: Omit<RoleItem, "id" | "membersCount" | "accessibleFoldersCount">
): Promise<RoleItem> {
  await new Promise((resolve) => setTimeout(resolve, 60));
  rolesData = rolesData.map((r) =>
    r.id === id
      ? {
          ...r,
          ...data,
          membersCount: data.members.length,
          accessibleFoldersCount: data.accessibleFolders.length,
        }
      : r
  );
  return { ...rolesData.find((r) => r.id === id)! };
}

export async function deleteRole(id: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 60));
  rolesData = rolesData.filter((r) => r.id !== id);
}

export const mockRoles = rolesData;
