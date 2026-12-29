import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch, LoginResponse, User } from '../services/api';

export function useAuth() {
  const queryClient = useQueryClient();

  // Get current user from session
  const { data: user, isLoading: loading } = useQuery<User | null>({
    queryKey: ['user'],
    queryFn: async () => {
      try {
        const response = await apiFetch<{ user: User }>('/accounts/me');
        return response.user;
      } catch {
        return null;
      }
    },
    staleTime: Infinity,
  });

  // Login mutation
  const loginMutation = useMutation({
    mutationFn: async (data: { email: string; password: string }) => {
      const response = await apiFetch<LoginResponse>('/accounts/login', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return response;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['user'] });
    },
  });

  // Logout mutation
  const logoutMutation = useMutation({
    mutationFn: async () => {
      await apiFetch('/accounts/logout', { method: 'POST' });
    },
    onSuccess: () => {
      queryClient.setQueryData(['user'], null);
    },
  });

  return {
    user,
    loading,
    login: loginMutation.mutate,
    logout: logoutMutation.mutate,
    isAuthenticated: !!user,
    role: user?.role_name || 'stagiaire',
  };
}