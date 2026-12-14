import { Thermometer } from 'lucide-react';

interface MannerTemperatureProps {
  score: number;
  compact?: boolean;
}

export function MannerTemperature({ score, compact = false }: MannerTemperatureProps) {
  const getColor = (score: number) => {
    if (score >= 80) return 'text-success';
    if (score >= 60) return 'text-blue-600';
    if (score >= 40) return 'text-yellow-600';
    return 'text-red-600';
  };

  const getBackgroundColor = (score: number) => {
    if (score >= 80) return 'bg-success';
    if (score >= 60) return 'bg-blue-600';
    if (score >= 40) return 'bg-yellow-600';
    return 'bg-red-600';
  };

  const getMessage = (score: number) => {
    if (score >= 90) return '매우 우수한 인플루언서입니다';
    if (score >= 80) return '신뢰할 수 있는 인플루언서입니다';
    if (score >= 70) return '좋은 인플루언서입니다';
    if (score >= 60) return '보통 수준입니다';
    if (score >= 40) return '주의가 필요합니다';
    return '후기 제출률이 낮습니다';
  };

  if (compact) {
    return (
      <div className="flex items-center gap-2">
        <Thermometer className={`h-4 w-4 ${getColor(score)}`} />
        <span className={`text-sm font-medium ${getColor(score)}`}>{score}°C</span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Thermometer className={`h-5 w-5 ${getColor(score)}`} />
          <span className="text-sm font-medium">매너 온도</span>
        </div>
        <span className={`text-xl font-bold ${getColor(score)}`}>{score}°C</span>
      </div>

      <div className="relative">
        <div className="bg-secondary h-3 w-full overflow-hidden rounded-full">
          <div
            className={`h-full ${getBackgroundColor(score)} transition-all duration-500`}
            style={{ width: `${score}%` }}
          />
        </div>
        <div className="text-muted-foreground mt-1 flex justify-between text-xs">
          <span>0°C</span>
          <span>50°C</span>
          <span>100°C</span>
        </div>
      </div>

      <p className="text-muted-foreground text-sm">{getMessage(score)}</p>

      <div className="text-muted-foreground space-y-1 text-xs">
        <p>• 90°C 이상: 후기 제출률 95% 이상, 품질 우수</p>
        <p>• 70-89°C: 후기 제출률 80% 이상, 일반적</p>
        <p>• 50-69°C: 후기 제출률 60% 이상</p>
        <p>• 50°C 미만: 후기 제출률 낮음, 주의 필요</p>
      </div>
    </div>
  );
}
