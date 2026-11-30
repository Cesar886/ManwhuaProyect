import { Badge } from '@mantine/core'
import { IconCrown } from '@tabler/icons-react'

export default function VipBadge({ compact = false }) {
  return (
    <Badge
      size="xs"
      variant="gradient"
      gradient={{ from: 'yellow', to: 'orange', deg: 90 }}
      leftSection={<IconCrown size={compact ? 9 : 10} stroke={2.5} />}
      styles={{
        root: {
          height: compact ? 16 : 18,
          paddingInline: compact ? 5 : 6,
          fontSize: compact ? 8 : 9,
          fontWeight: 800,
          letterSpacing: '0.04em',
          flexShrink: 0,
        },
        ...(compact ? { section: { marginRight: 2 } } : {}),
      }}
    >
      VIP
    </Badge>
  )
}
