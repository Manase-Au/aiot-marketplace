const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
async function main() {
  const role = await db.role.findUnique({
    where: { name: "ADMIN" }
  });
  const permission = await db.permission.findUnique({
    where: { key: "payouts.approve" }
  });
  if (!role || !permission) {
    throw new Error("ADMIN role or payouts.approve permission not found.");
  }
  await db.rolePermission.upsert({
    where: {
      roleId_permissionId: {
        roleId: role.id,
        permissionId: permission.id
      }
    },
    create: {
      roleId: role.id,
      permissionId: permission.id
    },
    update: {}
  });
  console.log("Successfully granted payouts.approve to ADMIN.");
}
main()
  .catch(console.error)
  .finally(() => db.$disconnect());
