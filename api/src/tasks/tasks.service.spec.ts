import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { AttendanceTaskHoursService } from '../timesheets/attendance-task-hours.service';
import { Test, TestingModule } from '@nestjs/testing';
import { TasksService } from './tasks.service';
import { PrismaService } from '../prisma/prisma.service';
import { WorkflowEngineService } from '../workflows/workflow-engine.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  createMockPrismaService,
  createMockWorkflowEngineService,
  createMockNotificationsService,
  DelegateMock,
} from '../../test/helpers/mocks.helper';
import { Role } from '../common/enums/role.enum';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AuthUser } from '../common/types/auth';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { SubmitTaskWorkDto } from './dto/submit-task-work.dto';
import { ReviewTaskDto } from './dto/review-task.dto';
import { BusinessUnitsService } from '../business-units/business-units.service';
import { OrganizationScopeService } from '../organizations/organization-scope.service';

// Helper to create valid mock AuthUser
function createMockAuthUser(
  role: Role,
  overrides: Partial<AuthUser> = {},
): AuthUser {
  return {
    id: 1,
    userId: 1,
    email: 'test@example.com',
    name: 'Test User',
    role,
    roles: [role],
    permissions: [],
    employeeId: role === Role.EMPLOYEE ? 101 : null,
    organizationId: 1,
    tokenType: 'Bearer',
    jti: null,
    ...overrides,
  };
}

// Type assertion to ensure mock Prisma delegates are not undefined and have Jest mock properties
function getPrismaDelegate(
  mockPrisma: ReturnType<typeof createMockPrismaService>,
  delegate: keyof PrismaService,
): DelegateMock {
  return mockPrisma[delegate] as unknown as DelegateMock;
}

describe('TasksService', () => {
  let service: TasksService;
  let mockPrisma: ReturnType<typeof createMockPrismaService>;
  let mockWorkflowEngine: ReturnType<typeof createMockWorkflowEngineService>;
  let mockNotifications: ReturnType<typeof createMockNotificationsService>;
  let mockBusinessUnitsService: {
    resolveScope: jest.Mock;
    buildDirectBUWhere: jest.Mock;
    buildEmployeeBUWhere: jest.Mock;
    assertRecordAccessible: jest.Mock;
  };

  const mockAdminUser = createMockAuthUser(Role.ADMIN, { userId: 1 });
  const mockManagerUser = createMockAuthUser(Role.MANAGER, { userId: 2 });
  const mockEmployeeUser = createMockAuthUser(Role.EMPLOYEE, {
    userId: 3,
    employeeId: 101,
  });

  beforeEach(async () => {
    // Create fresh mocks for each test!
    mockPrisma = createMockPrismaService();
    mockWorkflowEngine = createMockWorkflowEngineService();
    mockWorkflowEngine.forTransaction = jest
      .fn()
      .mockReturnValue(mockWorkflowEngine);
    mockPrisma.$transaction.mockImplementation((callback) =>
      callback(mockPrisma),
    );
    mockNotifications = createMockNotificationsService();
    mockBusinessUnitsService = {
      resolveScope: jest.fn().mockResolvedValue({
        organizationId: 1,
        allUnits: true,
        unitIds: [],
        assignedUnitId: null,
      }),
      buildDirectBUWhere: jest.fn().mockReturnValue({}),
      buildEmployeeBUWhere: jest.fn().mockReturnValue({}),
      assertRecordAccessible: jest.fn().mockResolvedValue(undefined),
    };
    getPrismaDelegate(mockPrisma, 'employee').findFirst.mockResolvedValue({
      id: 101,
      businessUnitId: null,
    });
    getPrismaDelegate(mockPrisma, 'employee').findFirst.mockResolvedValue({
      id: 101,
      businessUnitId: null,
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TasksService,
        { provide: CACHE_MANAGER, useValue: { del: jest.fn() } },
        {
          provide: AttendanceTaskHoursService,
          useValue: { recomputeTimesheetHours: jest.fn() },
        },
        { provide: PrismaService, useValue: mockPrisma },
        { provide: WorkflowEngineService, useValue: mockWorkflowEngine },
        { provide: NotificationsService, useValue: mockNotifications },
        {
          provide: BusinessUnitsService,
          useValue: mockBusinessUnitsService,
        },
        {
          provide: OrganizationScopeService,
          useValue: {
            getOrganizationIds: jest.fn().mockResolvedValue([1]),
            getRelatedOrganizationIds: jest.fn().mockResolvedValue([1]),
          },
        },
      ],
    }).compile();

    service = module.get<TasksService>(TasksService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should throw ForbiddenException if user is EMPLOYEE', async () => {
      await expect(
        service.create(
          { title: 'Test Task', projectId: 1 } as CreateTaskDto,
          createMockAuthUser(Role.EMPLOYEE, {
            userId: 3,
            employeeId: 101,
            organizationId: null,
          }),
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException if user has no organizationId', async () => {
      await expect(
        service.create(
          { title: 'Test Task', projectId: 1 } as CreateTaskDto,
          createMockAuthUser(Role.ADMIN, { organizationId: null }),
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('does not allow employees to create tasks in projects they are not assigned to', async () => {
      getPrismaDelegate(mockPrisma, 'project').findUnique.mockResolvedValueOnce(
        {
          id: 1,
          organizationId: 1,
          projectName: 'Restricted project',
          businessUnitId: null,
          managerId: 2,
          coManagers: [],
          assignedEmployees: [],
        },
      );

      await expect(
        service.create(
          { title: 'Unassigned task', projectId: 1 } as CreateTaskDto,
          mockEmployeeUser,
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(
        getPrismaDelegate(mockPrisma, 'task').create,
      ).not.toHaveBeenCalled();
    });

    it('allows employees to create projectless tasks assigned to themselves', async () => {
      const userDelegate = getPrismaDelegate(mockPrisma, 'user');
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      userDelegate.findUniqueOrThrow.mockResolvedValueOnce({
        id: mockEmployeeUser.userId,
        name: 'Employee',
        role: Role.EMPLOYEE,
        employeeId: mockEmployeeUser.employeeId,
        managerId: 2,
      });
      taskDelegate.create.mockResolvedValueOnce({
        id: 10,
        taskName: 'Personal task',
      });

      await service.create(
        { title: 'Personal task' } as CreateTaskDto,
        mockEmployeeUser,
      );

      expect(taskDelegate.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            organizationId: mockEmployeeUser.organizationId,
            projectId: undefined,
            assignedToUserId: mockEmployeeUser.userId,
            assignedToId: mockEmployeeUser.employeeId,
            assignedByUserId: mockEmployeeUser.userId,
          }),
        }),
      );
    });

    it.each(['APPROVED', 'REJECTED', 'COMPLETED'])(
      'does not allow creating a task in %s status',
      async (status) => {
        await expect(
          service.create(
            { title: 'Reviewed task', projectId: 1, status } as CreateTaskDto,
            mockAdminUser,
          ),
        ).rejects.toThrow(ForbiddenException);
        expect(
          getPrismaDelegate(mockPrisma, 'task').create,
        ).not.toHaveBeenCalled();
      },
    );

    it('should throw ForbiddenException if no taskName/title provided', async () => {
      await expect(
        service.create(
          { projectId: 1 } as unknown as CreateTaskDto,
          mockAdminUser,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException if no projectId provided', async () => {
      getPrismaDelegate(
        mockPrisma,
        'user',
      ).findUniqueOrThrow.mockRejectedValueOnce(
        new ForbiddenException('Project is required'),
      );
      await expect(
        service.create(
          { title: 'Test Task' } as unknown as CreateTaskDto,
          mockAdminUser,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw NotFoundException if project not found', async () => {
      const projectDelegate = getPrismaDelegate(mockPrisma, 'project');
      projectDelegate.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.create(
          { title: 'Test Task', projectId: 999 } as CreateTaskDto,
          mockAdminUser,
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException if manager tries to create task in non-assigned project', async () => {
      const projectDelegate = getPrismaDelegate(mockPrisma, 'project');
      getPrismaDelegate(mockPrisma, 'user').findUnique.mockResolvedValueOnce({
        id: 2,
        name: 'Other Manager',
        role: Role.MANAGER,
        employeeId: null,
        managerId: null,
      });
      projectDelegate.findUnique.mockResolvedValueOnce({
        id: 1,
        managerId: 99,
        organizationId: 1,
      });
      await expect(
        service.create(
          {
            title: 'Test Task',
            projectId: 1,
            assignedToUserId: 2,
          } as CreateTaskDto,
          mockManagerUser,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('allows a project manager to assign a task to an assigned employee outside their reporting tree', async () => {
      const projectDelegate = getPrismaDelegate(mockPrisma, 'project');
      const userDelegate = getPrismaDelegate(mockPrisma, 'user');
      const employeeDelegate = getPrismaDelegate(mockPrisma, 'employee');
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      projectDelegate.findUnique.mockResolvedValueOnce({
        id: 1,
        projectName: 'Managed Project',
        organizationId: 1,
        managerId: mockManagerUser.userId,
        coManagers: [],
        assignedEmployees: [{ id: 103 }],
      });
      userDelegate.findUnique.mockResolvedValueOnce({
        id: 22,
        name: 'Project Employee',
        role: Role.EMPLOYEE,
        employeeId: 103,
        managerId: 99,
      });
      employeeDelegate.findFirst.mockResolvedValueOnce({
        id: 103,
        businessUnitId: null,
      });
      taskDelegate.create.mockResolvedValueOnce({ id: 10, taskName: 'Task' });

      await service.create(
        {
          title: 'Task',
          projectId: 1,
          assignedToUserId: 22,
          employeeId: 103,
        } as CreateTaskDto,
        mockManagerUser,
      );

      expect(taskDelegate.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            projectId: 1,
            assignedToUserId: 22,
            assignedToId: 103,
          }),
        }),
      );
    });

    it('allows a manager to assign a projectless task to a direct report', async () => {
      const userDelegate = getPrismaDelegate(mockPrisma, 'user');
      const employeeDelegate = getPrismaDelegate(mockPrisma, 'employee');
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      userDelegate.findUnique.mockResolvedValueOnce({
        id: 22,
        name: 'Direct Report',
        role: Role.EMPLOYEE,
        employeeId: 103,
        managerId: mockManagerUser.userId,
      });
      employeeDelegate.findFirst.mockResolvedValueOnce({
        id: 103,
        businessUnitId: null,
      });
      taskDelegate.create.mockResolvedValueOnce({
        id: 10,
        taskName: 'Projectless task',
      });

      await service.create(
        {
          title: 'Projectless task',
          assignedToUserId: 22,
        } as CreateTaskDto,
        mockManagerUser,
      );

      expect(taskDelegate.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            projectId: undefined,
            assignedToUserId: 22,
            assignedToId: 103,
            assignedByUserId: mockManagerUser.userId,
          }),
        }),
      );
    });

    it('keeps project tasks limited to employees assigned to that project', async () => {
      const projectDelegate = getPrismaDelegate(mockPrisma, 'project');
      const userDelegate = getPrismaDelegate(mockPrisma, 'user');
      projectDelegate.findUnique.mockResolvedValueOnce({
        id: 1,
        managerId: mockManagerUser.userId,
        organizationId: 1,
        assignedEmployees: [],
      });
      userDelegate.findUnique.mockResolvedValueOnce({
        id: 22,
        name: 'Direct Report',
        role: Role.EMPLOYEE,
        employeeId: 103,
        managerId: mockManagerUser.userId,
      });

      await expect(
        service.create(
          {
            title: 'Project task',
            projectId: 1,
            assignedToUserId: 22,
          } as CreateTaskDto,
          mockManagerUser,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects a manager assigning a project task to an employee outside the project team', async () => {
      const projectDelegate = getPrismaDelegate(mockPrisma, 'project');
      const userDelegate = getPrismaDelegate(mockPrisma, 'user');
      projectDelegate.findUnique.mockResolvedValueOnce({
        id: 1,
        projectName: 'Managed Project',
        organizationId: 1,
        managerId: mockManagerUser.userId,
        coManagers: [],
        assignedEmployees: [],
      });
      userDelegate.findUnique.mockResolvedValueOnce({
        id: 22,
        name: 'Other Employee',
        role: Role.EMPLOYEE,
        employeeId: 103,
        managerId: 99,
      });

      await expect(
        service.create(
          {
            title: 'Task',
            projectId: 1,
            assignedToUserId: 22,
            employeeId: 103,
          } as CreateTaskDto,
          mockManagerUser,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw NotFoundException if assigned user not found', async () => {
      const projectDelegate = getPrismaDelegate(mockPrisma, 'project');
      const userDelegate = getPrismaDelegate(mockPrisma, 'user');
      projectDelegate.findUnique.mockResolvedValueOnce({
        id: 1,
        managerId: 2,
        organizationId: 1,
      });
      userDelegate.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.create(
          {
            title: 'Test Task',
            projectId: 1,
            assignedToUserId: 999,
          } as CreateTaskDto,
          mockAdminUser,
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException if manager tries to assign to non-employee', async () => {
      const projectDelegate = getPrismaDelegate(mockPrisma, 'project');
      const userDelegate = getPrismaDelegate(mockPrisma, 'user');
      projectDelegate.findUnique.mockResolvedValueOnce({
        id: 1,
        managerId: 2,
        organizationId: 1,
      });
      userDelegate.findUnique.mockResolvedValueOnce({
        id: 4,
        name: 'Other Manager',
        role: Role.MANAGER,
      });
      await expect(
        service.create(
          {
            title: 'Test Task',
            projectId: 1,
            assignedToUserId: 4,
          } as CreateTaskDto,
          mockManagerUser,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should create task successfully for admin', async () => {
      const projectDelegate = getPrismaDelegate(mockPrisma, 'project');
      const userDelegate = getPrismaDelegate(mockPrisma, 'user');
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      projectDelegate.findUnique.mockResolvedValueOnce({
        id: 1,
        projectName: 'Test Project',
        organizationId: 1,
      });
      userDelegate.findUnique.mockResolvedValueOnce({
        id: 3,
        name: 'Test Employee',
        role: Role.EMPLOYEE,
        employeeId: 101,
        managerId: 2,
      });
      taskDelegate.create.mockResolvedValueOnce({
        id: 1,
        taskName: 'Test Task',
      });

      const result = await service.create(
        {
          title: 'Test Task',
          projectId: 1,
          assignedToUserId: 3,
        } as CreateTaskDto,
        mockAdminUser,
      );
      expect(result).toEqual({ id: 1, taskName: 'Test Task' });
      expect(taskDelegate.create).toHaveBeenCalledTimes(1);
    });

    it('requires complete shoot details before creating a shoot task', async () => {
      await expect(
        service.create(
          { taskName: 'Studio shoot', taskType: 'SHOOT' } as CreateTaskDto,
          mockAdminUser,
        ),
      ).rejects.toThrow('Shoot tasks require a from date and to date');
      expect(
        getPrismaDelegate(mockPrisma, 'task').create,
      ).not.toHaveBeenCalled();
    });

    it('schedules existing attendance as upcoming for a future shoot', async () => {
      const employeeDelegate = getPrismaDelegate(mockPrisma, 'employee');
      const attendanceDelegate = getPrismaDelegate(mockPrisma, 'attendance');
      employeeDelegate.findUnique.mockResolvedValueOnce({
        organizationId: 1,
        shiftId: 4,
        organization: { timezone: 'UTC' },
      });
      getPrismaDelegate(mockPrisma, 'task').findFirst.mockResolvedValueOnce({
        id: 91,
      });
      attendanceDelegate.findUnique.mockResolvedValueOnce({
        id: 32,
        status: 'ABSENT',
        isShootDay: false,
        checkIn: null,
        checkOut: null,
      });

      await (service as any).syncShootAttendance(
        [117],
        new Date('2099-01-15T12:00:00.000Z'),
      );

      expect(
        getPrismaDelegate(mockPrisma, 'task').findFirst,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            shootDate: { lte: new Date('2099-01-15T00:00:00.000Z') },
            AND: expect.arrayContaining([
              expect.objectContaining({
                OR: [
                  {
                    shootEndDate: { gte: new Date('2099-01-15T00:00:00.000Z') },
                  },
                  { shootEndDate: null },
                ],
              }),
            ]),
          }),
        }),
      );

      expect(attendanceDelegate.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 32 },
          data: expect.objectContaining({
            status: 'UPCOMING',
            isShootDay: true,
          }),
        }),
      );
    });

    it.each([
      ['HOLIDAY', 'CORPORATE_HOLIDAY'],
      ['WEEKLY_OFF', 'WEEKLY_OFF'],
    ])(
      'marks an assigned shoot present on %s while preserving its calendar context',
      async (status, scheduledDayType) => {
        getPrismaDelegate(
          mockPrisma,
          'employee',
        ).findUnique.mockResolvedValueOnce({
          organizationId: 1,
          shiftId: 4,
          organization: { timezone: 'UTC' },
        });
        getPrismaDelegate(mockPrisma, 'task').findFirst.mockResolvedValueOnce({
          id: 91,
        });
        getPrismaDelegate(
          mockPrisma,
          'attendance',
        ).findUnique.mockResolvedValueOnce({
          id: 32,
          status,
          isShootDay: false,
          checkIn: null,
          checkOut: null,
        });

        await (service as any).syncShootAttendance(
          [117],
          new Date('2026-11-22T00:00:00.000Z'),
        );

        expect(
          getPrismaDelegate(mockPrisma, 'attendance').update,
        ).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              status: 'PRESENT',
              scheduledDayType,
              attendanceSource: 'SHOOT_ASSIGNMENT',
              creditedTaskId: 91,
            }),
          }),
        );
      },
    );

    it('creates a shoot without requiring an additional crew', async () => {
      const userDelegate = getPrismaDelegate(mockPrisma, 'user');
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      userDelegate.findUniqueOrThrow.mockResolvedValueOnce({
        id: mockAdminUser.userId,
        name: mockAdminUser.name,
        employeeId: null,
      });
      taskDelegate.create.mockResolvedValueOnce({
        id: 23,
        taskName: 'Solo studio shoot',
        taskType: 'SHOOT',
        shootCrew: [],
      });

      await service.create(
        {
          taskName: 'Solo studio shoot',
          taskType: 'SHOOT',
          shootClientName: 'Acme Client',
          shootLocation: 'Studio A',
          shootDate: '2026-11-03',
          shootEndDate: '2026-11-03',
          shootReportingTime: '09:30',
          shootEstimatedHours: 8,
        } as CreateTaskDto,
        mockAdminUser,
      );

      expect(taskDelegate.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            assignedToUserId: mockAdminUser.userId,
            shootCrew: { create: [] },
          }),
        }),
      );
    });

    it('creates shoots with a validated multi-role crew', async () => {
      const userDelegate = getPrismaDelegate(mockPrisma, 'user');
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      userDelegate.findMany.mockResolvedValueOnce([
        {
          id: 17,
          role: Role.EMPLOYEE,
          managerId: null,
          employeeId: 117,
          organizationId: 1,
        },
        {
          id: 18,
          role: Role.ADMIN,
          managerId: null,
          employeeId: null,
          organizationId: 1,
        },
      ]);
      userDelegate.findUniqueOrThrow.mockResolvedValueOnce({
        id: mockAdminUser.userId,
        name: mockAdminUser.name,
        employeeId: null,
      });
      taskDelegate.create.mockResolvedValueOnce({
        id: 24,
        taskName: 'Studio shoot',
        taskType: 'SHOOT',
      });

      await service.create(
        {
          taskName: 'Studio shoot',
          taskType: 'SHOOT',
          shootClientName: 'Acme Client',
          shootLocation: 'Studio A',
          shootDate: '2026-11-03',
          shootEndDate: '2026-11-03',
          shootReportingTime: '09:30',
          shootEstimatedHours: 8,
          shootCrewUserIds: [17, 18],
        } as CreateTaskDto,
        mockAdminUser,
      );

      expect(taskDelegate.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            taskType: 'SHOOT',
            shootClientName: 'Acme Client',
            shootCrew: {
              create: [{ userId: 17 }, { userId: 18 }],
            },
          }),
        }),
      );
    });

    it('allows a parent admin to assign a project task to a child employee', async () => {
      const projectDelegate = getPrismaDelegate(mockPrisma, 'project');
      const userDelegate = getPrismaDelegate(mockPrisma, 'user');
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      const employeeDelegate = getPrismaDelegate(mockPrisma, 'employee');
      const organizationScope = (service as any).organizationScopeService;
      jest
        .spyOn(organizationScope, 'getOrganizationIds')
        .mockResolvedValue([1, 2]);
      jest
        .spyOn(organizationScope, 'getRelatedOrganizationIds')
        .mockResolvedValue([1, 2]);
      projectDelegate.findFirst.mockResolvedValueOnce({
        id: 9,
        organizationId: 1,
        projectName: 'Parent Project',
        businessUnitId: null,
      });
      userDelegate.findFirst.mockResolvedValueOnce({
        id: 22,
        name: 'Child Employee',
        employeeId: 102,
        role: Role.EMPLOYEE,
        managerId: null,
      });
      employeeDelegate.findFirst.mockResolvedValueOnce({
        id: 102,
        businessUnitId: null,
      });
      taskDelegate.create.mockResolvedValueOnce({
        id: 10,
        taskName: 'Child task',
      });

      await service.create(
        {
          title: 'Child task',
          projectId: 9,
          assignedToUserId: 22,
          employeeId: 102,
        } as CreateTaskDto,
        mockAdminUser,
      );

      expect(taskDelegate.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            organizationId: 1,
            projectId: 9,
            assignedToId: 102,
            assignedToUserId: 22,
          }),
        }),
      );
    });
  });

  describe('findAll', () => {
    it('intersects manager task access with the manager BU scope', async () => {
      mockBusinessUnitsService.resolveScope.mockResolvedValueOnce({
        organizationId: 1,
        allUnits: false,
        unitIds: [10],
        assignedUnitId: 10,
      });
      mockBusinessUnitsService.buildDirectBUWhere.mockReturnValueOnce({
        organizationId: 1,
        businessUnitId: { in: [10] },
      });

      const where = await (service as any).getTaskAccessWhere(mockManagerUser);

      expect(where).toEqual({
        AND: [
          {
            organizationId: 1,
            OR: [
              { assignedToUserId: mockManagerUser.userId },
              { assignedByUserId: mockManagerUser.userId },
              {
                shootCrew: {
                  some: { userId: mockManagerUser.userId },
                },
              },
              { projectRef: { managerId: mockManagerUser.userId } },
              {
                projectRef: {
                  coManagers: { some: { id: mockManagerUser.userId } },
                },
              },
            ],
          },
          { organizationId: 1, businessUnitId: { in: [10] } },
        ],
      });
    });

    it('should return all tasks for admin', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      const mockTasks = [{ id: 1, taskName: 'Test Task' }];
      taskDelegate.findMany.mockResolvedValueOnce(mockTasks);

      const result = await service.findAll(mockAdminUser);
      expect(result).toEqual(mockTasks);
    });

    it('should return filtered tasks for employee', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      const mockTasks = [{ id: 1, taskName: 'Employee Task' }];
      taskDelegate.findMany.mockResolvedValueOnce(mockTasks);

      const result = await service.findAll(mockEmployeeUser);
      expect(result).toEqual(mockTasks);
      expect(taskDelegate.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: expect.arrayContaining([
              expect.objectContaining({
                OR: [
                  { assignedToUserId: mockEmployeeUser.userId },
                  { assignedByUserId: mockEmployeeUser.userId },
                  { assignedToId: mockEmployeeUser.employeeId },
                ],
              }),
            ]),
          }),
        }),
      );
    });
  });

  describe('findOne', () => {
    it('should throw NotFoundException if task not found', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce(null);
      await expect(service.findOne(999, mockAdminUser)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should return task if found', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      const mockTask = { id: 1, taskName: 'Test Task' };
      taskDelegate.findFirst.mockResolvedValueOnce(mockTask);

      const result = await service.findOne(1, mockAdminUser);
      expect(result).toEqual(mockTask);
    });
  });

  describe('update', () => {
    it('should throw ForbiddenException if user cannot manage task', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce(null);
      await expect(
        service.update(1, {} as UpdateTaskDto, mockManagerUser),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw NotFoundException if task not found', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce(null);
      await expect(
        service.update(1, {} as UpdateTaskDto, mockAdminUser),
      ).rejects.toThrow(NotFoundException);
    });

    it('should update task successfully', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 1,
        status: 'PENDING',
        organizationId: 1,
      });
      taskDelegate.update.mockResolvedValueOnce({
        id: 1,
        taskName: 'Updated Task',
      });

      const result = await service.update(
        1,
        { taskName: 'Updated Task' } as UpdateTaskDto,
        mockAdminUser,
      );
      expect(result).toEqual({ id: 1, taskName: 'Updated Task' });
    });

    it('rejects moving a task to a project in another organization', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      const projectDelegate = getPrismaDelegate(mockPrisma, 'project');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 1,
        organizationId: 1,
        projectId: 3,
        status: 'PENDING',
        shootCrew: [],
      });
      projectDelegate.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.update(1, { projectId: 9 } as UpdateTaskDto, mockAdminUser),
      ).rejects.toThrow(
        'Destination project must belong to the task organization',
      );
      expect(projectDelegate.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 9,
            organizationId: 1,
          }),
        }),
      );
    });

    it('blocks moving a task that has an active timer', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      const projectDelegate = getPrismaDelegate(mockPrisma, 'project');
      getPrismaDelegate(
        mockPrisma,
        'taskTimerSession',
      ).findFirst.mockResolvedValueOnce({
        id: 51,
      });
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 1,
        organizationId: 1,
        projectId: 3,
        status: 'IN_PROGRESS',
        shootCrew: [],
      });
      projectDelegate.findUnique.mockResolvedValueOnce({
        id: 9,
        projectName: 'Destination',
        organizationId: 1,
        businessUnitId: null,
        managerId: null,
        coManagers: [],
      });

      await expect(
        service.update(1, { projectId: 9 } as UpdateTaskDto, mockAdminUser),
      ).rejects.toThrow(
        'Tasks with tracked time or review history cannot be moved',
      );
      expect(taskDelegate.update).not.toHaveBeenCalled();
    });

    it('should allow a super admin to update a task', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 1,
        status: 'PENDING',
        organizationId: 1,
      });
      taskDelegate.update.mockResolvedValueOnce({
        id: 1,
        taskName: 'Updated by super admin',
      });

      const result = await service.update(
        1,
        { taskName: 'Updated by super admin' } as UpdateTaskDto,
        createMockAuthUser(Role.SUPER_ADMIN),
      );

      expect(result).toEqual({
        id: 1,
        taskName: 'Updated by super admin',
      });
      expect(taskDelegate.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 1, organizationId: 1 },
          data: expect.objectContaining({
            taskName: 'Updated by super admin',
          }),
        }),
      );
    });

    it('should persist task description and reference links independently', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 1,
        status: 'PENDING',
      });
      taskDelegate.update.mockResolvedValueOnce({
        id: 1,
        description: 'Step one\nStep two',
        links: 'https://example.com/spec',
      });

      await service.update(
        1,
        {
          description: 'Step one\nStep two',
          links: 'https://example.com/spec',
        } as UpdateTaskDto,
        mockAdminUser,
      );

      expect(taskDelegate.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            description: 'Step one\nStep two',
            links: 'https://example.com/spec',
          }),
        }),
      );
    });

    it('records the acting admin when a task is reassigned', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      const userDelegate = getPrismaDelegate(mockPrisma, 'user');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 1,
        status: 'PENDING',
        assignedToUserId: 3,
      });
      userDelegate.findUnique.mockResolvedValueOnce({
        id: 4,
        name: 'New Assignee',
        employeeId: 104,
        role: Role.EMPLOYEE,
        managerId: null,
      });
      taskDelegate.update.mockResolvedValueOnce({ id: 1 });

      await service.update(
        1,
        { assignedToUserId: 4 } as UpdateTaskDto,
        mockAdminUser,
      );

      expect(taskDelegate.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            assignedToUserId: 4,
            assignedByUserId: mockAdminUser.userId,
          }),
        }),
      );
    });

    it('keeps the original assigner when the assignee does not change', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      const userDelegate = getPrismaDelegate(mockPrisma, 'user');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 1,
        status: 'PENDING',
        assignedToUserId: 3,
      });
      userDelegate.findUnique.mockResolvedValueOnce({
        id: 3,
        name: 'Current Assignee',
        employeeId: 103,
        role: Role.EMPLOYEE,
        managerId: null,
      });
      taskDelegate.update.mockResolvedValueOnce({ id: 1 });

      await service.update(
        1,
        { assignedToUserId: 3 } as UpdateTaskDto,
        mockAdminUser,
      );

      const updateData = taskDelegate.update.mock.calls[0][0].data;
      expect(updateData.assignedToUserId).toBe(3);
      expect(updateData).not.toHaveProperty('assignedByUserId');
    });
  });

  describe('shoot completion', () => {
    it('allows an assigned employee crew member to start and complete a shoot', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst
        .mockResolvedValueOnce({
          id: 17,
          organizationId: 1,
          status: 'PENDING',
          taskType: 'SHOOT',
          assignedToUserId: 99,
          assignedToId: null,
          projectId: null,
          shootCrew: [{ userId: mockEmployeeUser.userId }],
        })
        .mockResolvedValueOnce({
          id: 17,
          organizationId: 1,
          status: 'IN_PROGRESS',
          taskType: 'SHOOT',
          assignedToUserId: 99,
          assignedToId: null,
          projectId: null,
          shootCrew: [{ userId: mockEmployeeUser.userId }],
        });
      taskDelegate.update
        .mockResolvedValueOnce({ id: 17, status: 'IN_PROGRESS' })
        .mockResolvedValueOnce({ id: 17, status: 'COMPLETED' });

      await expect(
        service.updateStatus(17, 'IN_PROGRESS', mockEmployeeUser),
      ).resolves.toEqual({ id: 17, status: 'IN_PROGRESS' });
      await expect(
        service.updateStatus(17, 'COMPLETED', mockEmployeeUser),
      ).resolves.toEqual({ id: 17, status: 'COMPLETED' });
    });

    it('requires an employee crew member to start a shoot before completion', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 16,
        organizationId: 1,
        status: 'PENDING',
        taskType: 'SHOOT',
        assignedToUserId: 99,
        assignedToId: null,
        projectId: null,
        shootCrew: [{ userId: mockEmployeeUser.userId }],
      });

      await expect(
        service.updateStatus(16, 'COMPLETED', mockEmployeeUser),
      ).rejects.toThrow('Start the shoot before marking it completed');
    });

    it('allows an assigned admin to complete a shoot', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 18,
        organizationId: 1,
        status: 'PENDING',
        taskType: 'SHOOT',
        assignedToUserId: mockAdminUser.userId,
        assignedToId: null,
        projectId: null,
        shootCrew: [],
      });
      taskDelegate.update.mockResolvedValueOnce({
        id: 18,
        status: 'COMPLETED',
      });

      await expect(
        service.updateStatus(18, 'COMPLETED', mockAdminUser),
      ).resolves.toEqual({ id: 18, status: 'COMPLETED' });
      expect(taskDelegate.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: 'COMPLETED' },
        }),
      );
    });

    it('does not allow an unassigned admin to complete a shoot', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 19,
        organizationId: 1,
        status: 'PENDING',
        taskType: 'SHOOT',
        assignedToUserId: 55,
        assignedToId: null,
        projectId: null,
        shootCrew: [],
      });

      await expect(
        service.updateStatus(19, 'COMPLETED', mockAdminUser),
      ).rejects.toThrow(ForbiddenException);
      expect(taskDelegate.update).not.toHaveBeenCalled();
    });
  });

  describe('task messages', () => {
    it('allows an assigning manager to read and send task messages', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      const messageDelegate = getPrismaDelegate(mockPrisma, 'taskMessage');
      taskDelegate.findFirst.mockResolvedValue({ id: 1 });
      messageDelegate.findMany.mockResolvedValueOnce([]);
      messageDelegate.create.mockResolvedValueOnce({
        id: 'message-1',
        taskId: 1,
        senderId: mockManagerUser.userId,
        content: 'Please review the submission.',
      });

      await expect(service.getMessages(1, mockManagerUser)).resolves.toEqual(
        [],
      );
      await expect(
        service.sendMessage(
          1,
          { content: 'Please review the submission.' },
          mockManagerUser,
        ),
      ).resolves.toEqual(expect.objectContaining({ id: 'message-1' }));
      expect(messageDelegate.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            taskId: 1,
            senderId: mockManagerUser.userId,
            content: 'Please review the submission.',
          }),
        }),
      );
    });

    it('denies task messages when the user cannot access the task', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce(null);

      await expect(service.getMessages(1, mockEmployeeUser)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('remove', () => {
    it('should throw ForbiddenException if manager cannot manage task', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce(null); // canManageTask (for manager) finds no task
      await expect(service.remove(1, mockManagerUser)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('should soft delete task for admin', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({ id: 1 });
      taskDelegate.update.mockResolvedValueOnce({ id: 1 });
      await service.remove(1, mockAdminUser);
      expect(taskDelegate.update).toHaveBeenCalledTimes(1);
    });

    it('should soft delete task for super admin', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({ id: 1 });
      taskDelegate.update.mockResolvedValueOnce({ id: 1 });
      await service.remove(
        1,
        createMockAuthUser(Role.SUPER_ADMIN, { userId: 9 }),
      );
      expect(taskDelegate.update).toHaveBeenCalledTimes(1);
    });

    it('allows an employee to soft delete a task they created', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 12,
        assignedByUserId: mockEmployeeUser.userId,
        taskType: 'GENERAL',
        shootCrew: [],
      });
      taskDelegate.update.mockResolvedValueOnce({ id: 12 });

      await service.remove(12, mockEmployeeUser);

      expect(taskDelegate.update).toHaveBeenCalledWith({
        where: { id: 12 },
        data: { deletedAt: expect.any(Date) },
      });
    });

    it('prevents an employee from deleting a task created by another user', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 13,
        assignedByUserId: 999,
        taskType: 'GENERAL',
        shootCrew: [],
      });

      await expect(service.remove(13, mockEmployeeUser)).rejects.toThrow(
        ForbiddenException,
      );
      expect(taskDelegate.update).not.toHaveBeenCalled();
    });
  });

  describe('importRecords', () => {
    it('should import valid records and skip invalid ones', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      const records = [{ title: 'Valid Task' }, { invalid: 'no title' }];
      taskDelegate.create.mockResolvedValueOnce({ id: 1 });

      const result = await service.importRecords(records, mockAdminUser);
      expect(result.imported).toEqual(1);
      expect(result.errors.length).toEqual(1);
    });
  });

  describe('getByPriority', () => {
    it('should return only tasks assigned to an EMPLOYEE', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findMany.mockResolvedValueOnce([]);

      await service.getByPriority(mockEmployeeUser);

      expect(taskDelegate.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: expect.arrayContaining([
              expect.objectContaining({
                OR: [
                  { assignedToUserId: mockEmployeeUser.userId },
                  { assignedByUserId: mockEmployeeUser.userId },
                  { assignedToId: mockEmployeeUser.employeeId },
                ],
              }),
            ]),
          }),
        }),
      );
    });

    it('includes assigned project tasks owned by a related organization', async () => {
      const organizationScope = (service as any).organizationScopeService;
      jest
        .spyOn(organizationScope, 'getRelatedOrganizationIds')
        .mockResolvedValue([1, 2]);

      const where = await (service as any).getTaskAccessWhere(mockEmployeeUser);

      expect(where.OR).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            organizationId: { in: [2] },
            OR: expect.arrayContaining([
              { assignedToUserId: mockEmployeeUser.userId },
              { assignedToId: mockEmployeeUser.employeeId },
            ]),
          }),
        ]),
      );
    });

    it('should return tasks grouped by priority', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findMany.mockResolvedValueOnce([
        { id: 1, priority: 'High' },
        { id: 2, priority: 'Medium' },
      ]);

      const result = await service.getByPriority(mockAdminUser);
      expect(result.High.length).toEqual(1);
      expect(result.Medium.length).toEqual(1);
    });
  });

  describe('getUpcoming', () => {
    it('should return upcoming tasks', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findMany.mockResolvedValueOnce([
        { id: 1, dueDate: new Date(Date.now() + 86400000) },
      ]);

      const result = await service.getUpcoming(mockAdminUser);
      expect(result.length).toEqual(1);
    });
  });

  describe('getByLead', () => {
    it('should return tasks for lead', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findMany.mockResolvedValueOnce([{ id: 1, leadId: 5 }]);

      const result = await service.getByLead(5, mockAdminUser);
      expect(result.length).toEqual(1);
    });
  });

  describe('getByDeal', () => {
    it('should return tasks for deal', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findMany.mockResolvedValueOnce([{ id: 1, dealId: 5 }]);

      const result = await service.getByDeal(5, mockAdminUser);
      expect(result.length).toEqual(1);
    });
  });

  describe('updateStatus', () => {
    it('should throw NotFoundException if task not found', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce(null);
      await expect(
        service.updateStatus(999, 'IN_PROGRESS', mockAdminUser),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException if employee tries to update unassigned task', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 1,
        status: 'PENDING',
        assignedToUserId: 999,
        assignedToId: null,
        projectId: 1,
      });
      await expect(
        service.updateStatus(1, 'IN_PROGRESS', mockEmployeeUser),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should update status successfully for employee', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 1,
        status: 'PENDING',
        assignedToUserId: 3,
        assignedToId: null,
        projectId: 1,
      });
      taskDelegate.update.mockResolvedValueOnce({
        id: 1,
        status: 'IN_PROGRESS',
      });

      const result = await service.updateStatus(
        1,
        'IN_PROGRESS',
        mockEmployeeUser,
      );
      expect(result.status).toEqual('IN_PROGRESS');
      const [queryParts, lockedTaskId] = mockPrisma.$queryRaw.mock.calls[0] as [
        TemplateStringsArray,
        number,
      ];
      expect(queryParts.join('')).toContain('IS NULL AS acquired');
      expect(lockedTaskId).toBe(1);
    });

    it('allows an assigned manager to submit their own task', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst
        .mockResolvedValueOnce({
          id: 1,
          organizationId: 1,
          status: 'IN_PROGRESS',
          assignedToUserId: mockManagerUser.userId,
          assignedToId: null,
          projectId: 1,
          taskType: 'GENERAL',
          shootCrew: [],
        })
        .mockResolvedValueOnce({
          id: 1,
          organizationId: 1,
          status: 'IN_PROGRESS',
          assignedToUserId: mockManagerUser.userId,
          assignedToId: null,
          projectId: 1,
          taskType: 'GENERAL',
          projectRef: { managerId: 99 },
        });
      taskDelegate.update.mockResolvedValueOnce({
        id: 1,
        status: 'SUBMITTED',
      });
      (
        mockWorkflowEngine.getInstanceByEntity as jest.Mock
      ).mockResolvedValueOnce(null);
      (mockWorkflowEngine.submitWorkflow as jest.Mock).mockResolvedValueOnce(
        {},
      );

      await expect(
        service.updateStatus(1, 'SUBMITTED', mockManagerUser),
      ).resolves.toEqual(expect.objectContaining({ status: 'SUBMITTED' }));
    });
  });

  describe('submitWork', () => {
    it('should throw NotFoundException if task not found for employee', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce(null);
      await expect(
        service.submitWork(
          1,
          {
            submissionLink: 'https://test.com',
            note: 'test note',
          } as SubmitTaskWorkDto,
          mockEmployeeUser,
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('should submit work successfully', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      const timesheetDelegate = getPrismaDelegate(mockPrisma, 'timesheet');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 1,
        status: 'IN_PROGRESS',
        organizationId: 1,
        projectId: 1,
        assignedToUserId: 3,
        projectRef: { managerId: 2 },
      });
      (
        mockWorkflowEngine.getInstanceByEntity as jest.Mock
      ).mockResolvedValueOnce(null);
      taskDelegate.update.mockResolvedValueOnce({
        id: 1,
        status: 'SUBMITTED',
      });
      (mockWorkflowEngine.submitWorkflow as jest.Mock).mockResolvedValueOnce(
        {},
      );

      const result = await service.submitWork(
        1,
        {
          submissionLink: 'https://test.com',
          note: 'test note',
        } as SubmitTaskWorkDto,
        mockEmployeeUser,
      );
      expect(result.status).toEqual('SUBMITTED');
      expect(mockWorkflowEngine.submitWorkflow).toHaveBeenCalledTimes(1);
      expect(timesheetDelegate.updateMany).toHaveBeenCalledWith({
        where: {
          taskId: 1,
          organizationId: 1,
          status: 'PENDING',
          deletedAt: null,
        },
        data: {
          status: 'SUBMITTED',
          submittedAt: expect.any(Date),
        },
      });
    });

    it('submits only pending timesheets linked to the submitted task', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      const timesheetDelegate = getPrismaDelegate(mockPrisma, 'timesheet');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 44,
        status: 'IN_PROGRESS',
        organizationId: 7,
        projectId: 3,
        assignedToUserId: 3,
        projectRef: { managerId: 2 },
      });
      taskDelegate.update.mockResolvedValueOnce({
        id: 44,
        status: 'SUBMITTED',
      });
      (mockWorkflowEngine.submitWorkflow as jest.Mock).mockResolvedValueOnce(
        {},
      );

      await service.submitWork(
        44,
        { note: 'Ready for review' } as SubmitTaskWorkDto,
        mockEmployeeUser,
      );

      expect(timesheetDelegate.updateMany).toHaveBeenCalledTimes(1);
      expect(timesheetDelegate.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            taskId: 44,
            organizationId: 7,
            status: 'PENDING',
            deletedAt: null,
          },
        }),
      );
    });

    it('keeps task and timesheet submission in the same transaction', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      const timesheetDelegate = getPrismaDelegate(mockPrisma, 'timesheet');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 45,
        status: 'IN_PROGRESS',
        organizationId: 1,
        projectId: 1,
        assignedToUserId: 3,
        projectRef: { managerId: 2 },
      });
      taskDelegate.update.mockResolvedValueOnce({
        id: 45,
        status: 'SUBMITTED',
      });
      timesheetDelegate.updateMany.mockRejectedValueOnce(
        new Error('timesheet update failed'),
      );

      await expect(
        service.submitWork(
          45,
          { note: 'Ready for review' } as SubmitTaskWorkDto,
          mockEmployeeUser,
        ),
      ).rejects.toThrow('timesheet update failed');
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockWorkflowEngine.submitWorkflow).not.toHaveBeenCalled();
    });
  });

  describe('reviewTask', () => {
    it('should throw ForbiddenException if user cannot manage task', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce(null); // canManageTask returns false
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 1,
        status: 'SUBMITTED',
      });
      await expect(
        service.reviewTask(
          1,
          { decision: 'APPROVED' } as ReviewTaskDto,
          mockManagerUser,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw BadRequestException if task is already approved', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 1,
        status: 'APPROVED',
      });
      await expect(
        service.reviewTask(
          1,
          { decision: 'APPROVED' } as ReviewTaskDto,
          mockAdminUser,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should approve task successfully', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 1,
        status: 'SUBMITTED',
      });
      taskDelegate.update.mockResolvedValueOnce({
        id: 1,
        status: 'APPROVED',
        assignedToUserId: 3,
        reviewedByUser: { id: 1, name: 'Admin' },
        taskName: 'Test Task',
      });
      (mockWorkflowEngine.approveWorkflow as jest.Mock).mockResolvedValueOnce(
        {},
      );

      const result = await service.reviewTask(
        1,
        { decision: 'APPROVED', remarks: 'Looks good!' } as ReviewTaskDto,
        mockAdminUser,
      );
      expect(result.status).toEqual('APPROVED');
      expect(mockWorkflowEngine.approveWorkflow).toHaveBeenCalledTimes(1);
    });

    it('should reject task successfully', async () => {
      const taskDelegate = getPrismaDelegate(mockPrisma, 'task');
      taskDelegate.findFirst.mockResolvedValueOnce({
        id: 1,
        status: 'SUBMITTED',
      });
      taskDelegate.update.mockResolvedValueOnce({
        id: 1,
        status: 'REJECTED',
        assignedToUserId: 3,
        reviewedByUser: { id: 1, name: 'Admin' },
        taskName: 'Test Task',
      });
      (mockWorkflowEngine.rejectWorkflow as jest.Mock).mockResolvedValueOnce(
        {},
      );

      const result = await service.reviewTask(
        1,
        { decision: 'REJECTED', remarks: 'Needs changes' } as ReviewTaskDto,
        mockAdminUser,
      );
      expect(result.status).toEqual('REJECTED');
      expect(mockWorkflowEngine.rejectWorkflow).toHaveBeenCalledTimes(1);
    });
  });

  describe('assertUserIsWorking', () => {
    it('requires check-in for flexible task tracking', async () => {
      getPrismaDelegate(mockPrisma, 'employee').findFirst.mockResolvedValueOnce(
        {
          shift: { type: 'FLEXIBLE' },
        },
      );
      getPrismaDelegate(
        mockPrisma,
        'attendance',
      ).findFirst.mockResolvedValueOnce(null);

      await expect(
        (service as any).assertUserIsWorking(mockEmployeeUser),
      ).rejects.toThrow(
        'Check in and end any break before starting a task timer',
      );
    });

    it('blocks flexible task tracking while a break is open', async () => {
      getPrismaDelegate(mockPrisma, 'employee').findFirst.mockResolvedValueOnce(
        {
          shift: { type: 'FLEXIBLE' },
        },
      );
      getPrismaDelegate(
        mockPrisma,
        'attendance',
      ).findFirst.mockResolvedValueOnce({
        id: 10,
        breaks: [{ endedAt: null }],
        shift: { type: 'FLEXIBLE' },
      });

      await expect(
        (service as any).assertUserIsWorking(mockEmployeeUser),
      ).rejects.toThrow(
        'End your break before starting or resuming a task timer',
      );
    });
  });
});
