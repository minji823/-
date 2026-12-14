'use client';

import { useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { registerBrandAction } from '@/lib/actions/brand';

interface FormValues {
  businessName: string;
  businessRegistrationNo: string;
}

export function BrandRegistrationForm() {
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    defaultValues: { businessName: '', businessRegistrationNo: '' },
  });

  const onSubmit = (data: FormValues) => {
    setServerError(null);
    startTransition(async () => {
      const result = await registerBrandAction({
        businessName: data.businessName,
        businessRegistrationNo: data.businessRegistrationNo.trim() || undefined,
      });
      if (!result.ok) {
        setServerError(result.error);
        return;
      }
      toast.success('입점사 정보를 등록했습니다.', {
        description: '관리자의 사업자 인증 후 캠페인 등록이 가능합니다.',
      });
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>입점사 정보 등록</CardTitle>
        <CardDescription>
          캠페인을 등록하려면 먼저 입점사(사업자) 정보를 입력해주세요. 관리자가 사업자 인증을
          완료하면 캠페인 등록이 가능합니다.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="businessName">사업자명 *</Label>
            <Input
              id="businessName"
              {...register('businessName', { required: '사업자명을 입력해주세요' })}
              placeholder="예: 주식회사 비나투어스"
            />
            {errors.businessName && (
              <p className="text-destructive text-sm">{errors.businessName.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="businessRegistrationNo">사업자등록번호 (선택)</Label>
            <Input
              id="businessRegistrationNo"
              {...register('businessRegistrationNo')}
              placeholder="123-45-67890"
            />
            <p className="text-muted-foreground text-xs">
              인증 절차에 사용되며, 외부에 노출되지 않습니다.
            </p>
          </div>

          {serverError && <p className="text-destructive text-sm">{serverError}</p>}

          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? '등록 중...' : '등록하기'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
