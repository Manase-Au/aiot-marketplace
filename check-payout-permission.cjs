const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
async function main() {
  const role = await db.role.findUnique({
    where: { name: "ADMIN" },
    include: {
      permissions: {
        include: { permission: true }
      }
    }
  });
  const permission = await db.permission.findUnique({
    where: { key: "payouts.approve" }
  });
  console.log(JSON.stringify({
    adminRoleFound: !!role,
    permissionExists: !!permission,
    adminHasPermission: role?.permissions.some(
      item => item.permission.key === "payouts.approve"
    ) ?? false
  }, null, 2));
}
main()
  .catch(console.error)
  .finally(() => db.$disconnect());
