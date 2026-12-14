import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

// 어드민 화면 공용 통계 카드. 대시보드·캠페인별 지원자·전체 지원내역 세 곳이
// 같은 모양을 쓴다. 서버 컴포넌트에서도 쓰이므로 별도 파일에 두어 목록 컨트롤
// (클라이언트 훅 모음)을 딸려 들이지 않게 한다.
export function AdminStatCard({
  label,
  value,
  icon: Icon,
  valueClassName,
}: {
  label: string;
  value: number;
  icon?: React.ComponentType<{ className?: string }>;
  valueClassName?: string;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-muted-foreground text-sm">{label}</CardTitle>
        {Icon && <Icon className="text-muted-foreground h-4 w-4" />}
      </CardHeader>
      <CardContent>
        <div className={`text-2xl font-bold ${valueClassName ?? ''}`}>{value}</div>
      </CardContent>
    </Card>
  );
}
