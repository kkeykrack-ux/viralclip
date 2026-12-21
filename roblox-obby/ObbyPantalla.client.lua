--[[
	OBBY AVENTURA - Pantalla del jugador
	Pégalo como "LocalScript" dentro de StarterPlayer > StarterPlayerScripts.
	Muestra avisos (checkpoints, meta) y un botón para volver al inicio.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local jugador = Players.LocalPlayer
local remotos = ReplicatedStorage:WaitForChild("ObbyRemotos")
local notificar = remotos:WaitForChild("Notificar")
local reiniciar = remotos:WaitForChild("Reiniciar")
local comprar = remotos:WaitForChild("Comprar")
local equipar = remotos:WaitForChild("Equipar")
local abrirTienda = remotos:WaitForChild("AbrirTienda")
local catalogo = remotos:WaitForChild("Catalogo")
local monedas = jugador:WaitForChild("leaderstats"):WaitForChild("Monedas")
local inventario = jugador:WaitForChild("Inventario")

local gui = Instance.new("ScreenGui")
gui.Name = "ObbyUI"
gui.ResetOnSpawn = false
gui.Parent = jugador:WaitForChild("PlayerGui")

local function redondear(obj, radio)
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(0, radio)
	c.Parent = obj
end

-- Aviso que baja desde arriba
local OCULTO = UDim2.new(0.5, 0, 0, -90)
local VISIBLE = UDim2.new(0.5, 0, 0, 20)

local aviso = Instance.new("TextLabel")
aviso.AnchorPoint = Vector2.new(0.5, 0)
aviso.Position = OCULTO
aviso.Size = UDim2.fromOffset(440, 76)
aviso.BackgroundColor3 = Color3.fromRGB(25, 25, 40)
aviso.BackgroundTransparency = 0.15
aviso.TextColor3 = Color3.new(1, 1, 1)
aviso.Font = Enum.Font.FredokaOne
aviso.TextScaled = true
aviso.Text = ""
aviso.Parent = gui
redondear(aviso, 14)
local relleno = Instance.new("UIPadding")
relleno.PaddingLeft = UDim.new(0, 12)
relleno.PaddingRight = UDim.new(0, 12)
relleno.PaddingTop = UDim.new(0, 8)
relleno.PaddingBottom = UDim.new(0, 8)
relleno.Parent = aviso

local turno = 0
notificar.OnClientEvent:Connect(function(texto, especial)
	turno += 1
	local mio = turno
	aviso.Text = texto
	aviso.BackgroundColor3 = especial and Color3.fromRGB(230, 160, 0) or Color3.fromRGB(25, 25, 40)
	TweenService:Create(aviso, TweenInfo.new(0.35, Enum.EasingStyle.Back), { Position = VISIBLE }):Play()
	task.wait(especial and 4 or 2.2)
	if mio == turno then
		TweenService:Create(aviso, TweenInfo.new(0.3), { Position = OCULTO }):Play()
	end
end)

-- Botón para volver al inicio (pide confirmación)
local boton = Instance.new("TextButton")
boton.AnchorPoint = Vector2.new(0, 1)
boton.Position = UDim2.new(0, 16, 1, -16)
boton.Size = UDim2.fromOffset(190, 46)
boton.BackgroundColor3 = Color3.fromRGB(200, 60, 60)
boton.TextColor3 = Color3.new(1, 1, 1)
boton.Font = Enum.Font.FredokaOne
boton.TextScaled = true
boton.Text = "↺ Volver al inicio"
boton.Parent = gui
redondear(boton, 12)

local confirmando = false
boton.Activated:Connect(function()
	if not confirmando then
		confirmando = true
		boton.Text = "¿Seguro? Toca otra vez"
		task.delay(3, function()
			confirmando = false
			boton.Text = "↺ Volver al inicio"
		end)
		return
	end
	confirmando = false
	boton.Text = "↺ Volver al inicio"
	reiniciar:FireServer()
end)

----------------------------------------------------------------------
-- TIENDA
----------------------------------------------------------------------
local FUENTE = Enum.Font.FredokaOne

local function texto(props)
	local t = Instance.new(props.Clase or "TextLabel")
	t.BackgroundTransparency = 1
	t.TextColor3 = Color3.new(1, 1, 1)
	t.Font = FUENTE
	t.TextScaled = true
	for k, v in pairs(props) do
		if k ~= "Clase" then t[k] = v end
	end
	return t
end

-- Botón para abrir la tienda (encima de "Volver al inicio")
local botonTienda = texto({
	Clase = "TextButton",
	AnchorPoint = Vector2.new(0, 1),
	Position = UDim2.new(0, 16, 1, -72),
	Size = UDim2.fromOffset(190, 46),
	BackgroundTransparency = 0,
	BackgroundColor3 = Color3.fromRGB(255, 170, 0),
	Text = "🛒 Tienda",
	Parent = gui,
})
redondear(botonTienda, 12)

-- Ventana
local ventana = Instance.new("Frame")
ventana.AnchorPoint = Vector2.new(0.5, 0.5)
ventana.Position = UDim2.fromScale(0.5, 0.5)
ventana.Size = UDim2.fromScale(0.9, 0.8)
ventana.BackgroundColor3 = Color3.fromRGB(30, 30, 50)
ventana.Visible = false
ventana.Parent = gui
redondear(ventana, 18)
local limite = Instance.new("UISizeConstraint")
limite.MaxSize = Vector2.new(520, 520)
limite.Parent = ventana

texto({
	Position = UDim2.fromOffset(16, 12),
	Size = UDim2.new(0.5, -16, 0, 40),
	TextXAlignment = Enum.TextXAlignment.Left,
	Text = "🛒 Tienda",
	Parent = ventana,
})
local saldo = texto({
	AnchorPoint = Vector2.new(1, 0),
	Position = UDim2.new(1, -64, 0, 16),
	Size = UDim2.fromOffset(150, 32),
	TextXAlignment = Enum.TextXAlignment.Right,
	TextColor3 = Color3.fromRGB(255, 215, 0),
	Parent = ventana,
})
local cerrar = texto({
	Clase = "TextButton",
	AnchorPoint = Vector2.new(1, 0),
	Position = UDim2.new(1, -12, 0, 12),
	Size = UDim2.fromOffset(40, 40),
	BackgroundTransparency = 0,
	BackgroundColor3 = Color3.fromRGB(200, 60, 60),
	Text = "X",
	Parent = ventana,
})
redondear(cerrar, 10)

local lista = Instance.new("ScrollingFrame")
lista.Position = UDim2.fromOffset(12, 66)
lista.Size = UDim2.new(1, -24, 1, -78)
lista.BackgroundTransparency = 1
lista.BorderSizePixel = 0
lista.ScrollBarThickness = 6
lista.CanvasSize = UDim2.new()
lista.AutomaticCanvasSize = Enum.AutomaticSize.Y
lista.Parent = ventana
local orden = Instance.new("UIListLayout")
orden.Padding = UDim.new(0, 8)
orden.SortOrder = Enum.SortOrder.LayoutOrder
orden.Parent = lista

local tarjetas = {} -- id -> { boton, precio }

for _, art in ipairs(catalogo:GetChildren()) do
	local tarjeta = Instance.new("Frame")
	tarjeta.Size = UDim2.new(1, -8, 0, 78)
	tarjeta.LayoutOrder = art:GetAttribute("Orden") or 0
	tarjeta.BackgroundColor3 = Color3.fromRGB(50, 50, 75)
	tarjeta.Parent = lista
	redondear(tarjeta, 12)

	texto({
		Position = UDim2.fromOffset(8, 9),
		Size = UDim2.fromOffset(60, 60),
		Text = art:GetAttribute("Icono") or "⭐",
		Parent = tarjeta,
	})
	texto({
		Position = UDim2.fromOffset(76, 8),
		Size = UDim2.new(1, -220, 0, 30),
		TextXAlignment = Enum.TextXAlignment.Left,
		Text = art:GetAttribute("Nombre") or art.Name,
		Parent = tarjeta,
	})
	texto({
		Position = UDim2.fromOffset(76, 40),
		Size = UDim2.new(1, -220, 0, 28),
		TextXAlignment = Enum.TextXAlignment.Left,
		TextColor3 = Color3.fromRGB(200, 200, 220),
		Font = Enum.Font.Gotham,
		Text = art:GetAttribute("Descripcion") or "",
		Parent = tarjeta,
	})
	local botonCompra = texto({
		Clase = "TextButton",
		AnchorPoint = Vector2.new(1, 0.5),
		Position = UDim2.new(1, -10, 0.5, 0),
		Size = UDim2.fromOffset(126, 48),
		BackgroundTransparency = 0,
		Parent = tarjeta,
	})
	redondear(botonCompra, 10)

	local id = art.Name
	botonCompra.Activated:Connect(function()
		if inventario:FindFirstChild(id) then
			equipar:FireServer(id)
		else
			comprar:FireServer(id)
		end
	end)
	tarjetas[id] = { botonCompra = botonCompra, precio = art:GetAttribute("Precio") or 0 }
end

local function refrescar()
	saldo.Text = "🪙 " .. monedas.Value
	for id, t in pairs(tarjetas) do
		local tengo = inventario:FindFirstChild(id)
		if not tengo then
			t.botonCompra.Text = "🪙 " .. t.precio
			t.botonCompra.BackgroundColor3 = monedas.Value >= t.precio
				and Color3.fromRGB(40, 180, 80) or Color3.fromRGB(110, 110, 120)
		elseif tengo.Value then
			t.botonCompra.Text = "Quitar"
			t.botonCompra.BackgroundColor3 = Color3.fromRGB(230, 120, 30)
		else
			t.botonCompra.Text = "Equipar"
			t.botonCompra.BackgroundColor3 = Color3.fromRGB(0, 140, 255)
		end
	end
end

local function vigilar(valor)
	valor.Changed:Connect(refrescar)
end
for _, v in ipairs(inventario:GetChildren()) do vigilar(v) end
inventario.ChildAdded:Connect(function(v)
	vigilar(v)
	refrescar()
end)
monedas.Changed:Connect(refrescar)
refrescar()

local function mostrarTienda(visible)
	ventana.Visible = visible
	if visible then refrescar() end
end
botonTienda.Activated:Connect(function() mostrarTienda(not ventana.Visible) end)
cerrar.Activated:Connect(function() mostrarTienda(false) end)
abrirTienda.OnClientEvent:Connect(function() mostrarTienda(true) end)

----------------------------------------------------------------------
-- CRONÓMETRO (abajo en el centro)
----------------------------------------------------------------------
local RunService = game:GetService("RunService")
local etapa = jugador:WaitForChild("leaderstats"):WaitForChild("Etapa")

local function formatearTiempo(t)
	local minutos = math.floor(t / 60)
	return string.format("%d:%05.2f", minutos, t - minutos * 60)
end

local panelReloj = Instance.new("Frame")
panelReloj.AnchorPoint = Vector2.new(0.5, 1)
panelReloj.Position = UDim2.new(0.5, 0, 1, -16)
panelReloj.Size = UDim2.fromOffset(280, 70)
panelReloj.BackgroundColor3 = Color3.fromRGB(25, 25, 40)
panelReloj.BackgroundTransparency = 0.2
panelReloj.Parent = gui
redondear(panelReloj, 14)

local reloj = texto({
	Position = UDim2.fromOffset(10, 4),
	Size = UDim2.new(1, -20, 0, 40),
	Text = "",
	Parent = panelReloj,
})
local recordTexto = texto({
	Position = UDim2.fromOffset(10, 44),
	Size = UDim2.new(1, -20, 0, 22),
	TextColor3 = Color3.fromRGB(255, 215, 0),
	Text = "",
	Parent = panelReloj,
})

RunService.RenderStepped:Connect(function()
	local inicioCarrera = jugador:GetAttribute("InicioCarrera")
	local final = jugador:GetAttribute("TiempoFinal")
	if inicioCarrera then
		reloj.Text = "⏱️ " .. formatearTiempo(workspace:GetServerTimeNow() - inicioCarrera)
		reloj.TextColor3 = Color3.new(1, 1, 1)
	elseif final then
		reloj.Text = "🏁 " .. formatearTiempo(final)
		reloj.TextColor3 = Color3.fromRGB(255, 215, 0)
	elseif etapa.Value == 0 then
		reloj.Text = "⏱️ ¡Cruza la SALIDA!"
		reloj.TextColor3 = Color3.fromRGB(150, 255, 170)
	else
		reloj.Text = "Vuelve al inicio para competir"
		reloj.TextColor3 = Color3.fromRGB(200, 200, 220)
	end
	local mejor = jugador:GetAttribute("MejorTiempo")
	recordTexto.Text = mejor and ("🥇 Tu récord: " .. formatearTiempo(mejor)) or "🥇 Sin récord todavía"
end)
