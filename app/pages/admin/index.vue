<script setup lang="ts">
// The backend canonicalizes admin, staff and superuser accounts to super_admin
// and routes them to this operations workspace. Keep one authorized view for
// both admin and superadmin accounts rather than maintaining divergent data.
</script>
<template>
  <WorkspaceDashboard role="admin" />
</template>
